package handler

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"mime/multipart"
	"strings"
	"testing"
)

func TestReadToken(t *testing.T) {
	casos := []struct {
		nombre  string
		headers map[string]string
		user    string
		secret  string
		ok      bool
	}{
		{"bearer con guion bajo en el secreto", map[string]string{"authorization": "Bearer mc_u1_ab_cd"}, "u1", "ab_cd", true},
		{"bearer sin distinguir mayúsculas", map[string]string{"authorization": "bearer mc_u1_xyz"}, "u1", "xyz", true},
		{"x-api-key", map[string]string{"x-api-key": "mc_u1_xyz"}, "u1", "xyz", true},
		{"authorization gana", map[string]string{"authorization": "Bearer mc_a_b", "x-api-key": "mc_c_d"}, "a", "b", true},
		{"authorization ajeno cae a x-api-key", map[string]string{"authorization": "Basic abc", "x-api-key": "mc_u1_xyz"}, "u1", "xyz", true},
		{"vacío", map[string]string{}, "", "", false},
		{"sin prefijo mc_", map[string]string{"authorization": "Bearer otro"}, "", "", false},
		{"usuario vacío", map[string]string{"authorization": "Bearer mc__x"}, "", "", false},
		{"secreto vacío", map[string]string{"authorization": "Bearer mc_u1_"}, "", "", false},
		{"sin secreto", map[string]string{"x-api-key": "mc_u1"}, "", "", false},
	}
	for _, c := range casos {
		t.Run(c.nombre, func(t *testing.T) {
			u, s, ok := readToken(c.headers)
			if u != c.user || s != c.secret || ok != c.ok {
				t.Fatalf("readToken = (%q, %q, %v); se esperaba (%q, %q, %v)", u, s, ok, c.user, c.secret, c.ok)
			}
		})
	}
}

func multipartBody(t *testing.T, campos map[string]string, archivos map[string][2]string) (string, []byte) {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for k, v := range campos {
		if err := w.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	for k, v := range archivos {
		fw, err := w.CreateFormFile(k, v[0])
		if err != nil {
			t.Fatal(err)
		}
		fw.Write([]byte(v[1]))
	}
	w.Close()
	return w.FormDataContentType(), buf.Bytes()
}

func TestReadUploadMultipart(t *testing.T) {
	ct, body := multipartBody(t,
		map[string]string{"origen": "gmail", "uuid": "ABC", "gmail_message_id": "g1"},
		map[string][2]string{"xml": {"a.xml", "<xml/>"}, "pdf": {"a.pdf", "%PDF-1.4 x"}})
	up, status, err := readUpload(strings.Replace(ct, "multipart/form-data", "Multipart/Form-Data", 1), body)
	if err != nil || status != 0 {
		t.Fatalf("status %d err %v", status, err)
	}
	if string(up.XML) != "<xml/>" || string(up.PDF) != "%PDF-1.4 x" || up.XMLName != "a.xml" || up.PDFName != "a.pdf" ||
		up.Origen != "gmail" || up.UUID != "ABC" || up.GmailID != "g1" {
		t.Fatalf("upload inesperado: %+v", up)
	}
}

func TestReadUploadMultipartSinNombre(t *testing.T) {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for _, n := range []string{"xml", "pdf"} {
		fw, _ := w.CreateFormField(n)
		if n == "xml" {
			fw.Write([]byte("<x/>"))
		} else {
			fw.Write([]byte("%PDF-1"))
		}
	}
	w.Close()
	up, status, err := readUpload(w.FormDataContentType(), buf.Bytes())
	if err != nil || status != 0 || up.XMLName != "factura.xml" || up.PDFName != "factura.pdf" {
		t.Fatalf("status %d err %v up %+v", status, err, up)
	}
}

func TestReadUploadJSON(t *testing.T) {
	b, _ := json.Marshal(map[string]string{
		"xml_base64": base64.StdEncoding.EncodeToString([]byte("<xml/>")),
		"pdf_base64": base64.StdEncoding.EncodeToString([]byte("%PDF-1.7")),
		"origen":     "gmail", "uuid": "U", "gmail_message_id": "g2",
	})
	up, status, err := readUpload("application/json; charset=utf-8", b)
	if err != nil || status != 0 {
		t.Fatalf("status %d err %v", status, err)
	}
	if string(up.XML) != "<xml/>" || string(up.PDF) != "%PDF-1.7" || up.XMLName != "factura.xml" || up.PDFName != "factura.pdf" ||
		up.Origen != "gmail" || up.UUID != "U" || up.GmailID != "g2" {
		t.Fatalf("upload inesperado: %+v", up)
	}
}

func TestReadUploadRejects(t *testing.T) {
	jsonBody := func(m map[string]string) []byte { b, _ := json.Marshal(m); return b }
	b64 := func(s string) string { return base64.StdEncoding.EncodeToString([]byte(s)) }

	ctSin, bSin := multipartBody(t, map[string]string{"origen": "x"}, nil)
	ctGrande, bGrande := multipartBody(t, nil, map[string][2]string{"xml": {"a.xml", strings.Repeat("a", 1048577)}})
	ctLimite, bLimite := multipartBody(t, nil, map[string][2]string{"xml": {"a.xml", strings.Repeat("a", 1048576)}})
	ctPdf, bPdf := multipartBody(t, nil, map[string][2]string{"xml": {"a.xml", "<x/>"}, "pdf": {"a.pdf", "hola"}})
	ctPdfGrande, bPdfGrande := multipartBody(t, nil, map[string][2]string{"xml": {"a.xml", "<x/>"}, "pdf": {"a.pdf", "%PDF-" + strings.Repeat("a", 10485760)}})

	casos := []struct {
		nombre string
		ct     string
		body   []byte
		status int
	}{
		{"multipart sin xml", ctSin, bSin, 422},
		{"multipart xml grande", ctGrande, bGrande, 413},
		{"multipart xml en el límite", ctLimite, bLimite, 0},
		{"multipart pdf inválido", ctPdf, bPdf, 422},
		{"multipart pdf grande", ctPdfGrande, bPdfGrande, 413},
		{"json sin xml", "application/json", jsonBody(map[string]string{"origen": "x"}), 422},
		{"json base64 inválido", "application/json", jsonBody(map[string]string{"xml_base64": "***"}), 422},
		{"json inválido", "application/json", []byte("{"), 422},
		{"json xml grande", "application/json", jsonBody(map[string]string{"xml_base64": b64(strings.Repeat("a", 1048577))}), 413},
		{"json pdf inválido", "application/json", jsonBody(map[string]string{"xml_base64": b64("<x/>"), "pdf_base64": b64("hola")}), 422},
		{"texto plano", "text/plain", []byte("hola"), 415},
		{"sin content-type", "", []byte("hola"), 415},
	}
	for _, c := range casos {
		t.Run(c.nombre, func(t *testing.T) {
			_, status, err := readUpload(c.ct, c.body)
			if status != c.status {
				t.Fatalf("status %d; se esperaba %d (err %v)", status, c.status, err)
			}
			if c.status != 0 && (err == nil || err.Error() == "") {
				t.Fatal("se esperaba un error con mensaje")
			}
		})
	}
}

func TestReadUploadMultipartBoundaryMinusculas(t *testing.T) {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	if err := w.SetBoundary("------------------------kmwQ9FTu9JBhz9v4cbS20e"); err != nil {
		t.Fatal(err)
	}
	fw, _ := w.CreateFormFile("xml", "a.xml")
	fw.Write([]byte("<xml/>"))
	w.Close()
	// Appwrite pasa el valor completo del header a minúsculas.
	ct := strings.ToLower(w.FormDataContentType())
	up, status, err := readUpload(ct, buf.Bytes())
	if err != nil || status != 0 {
		t.Fatalf("status %d err %v", status, err)
	}
	if string(up.XML) != "<xml/>" || up.XMLName != "a.xml" {
		t.Fatalf("upload inesperado: %+v", up)
	}
}

func TestReadUploadMultipartBoundaryDistinto(t *testing.T) {
	_, body := multipartBody(t, nil, map[string][2]string{"xml": {"a.xml", "<xml/>"}})
	_, status, err := readUpload("multipart/form-data; boundary=otro", body)
	if err == nil || status != 422 {
		t.Fatalf("esperaba 422, status %d err %v", status, err)
	}
}
