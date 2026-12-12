package handler

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
)

const testUUID = "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA"

func hexHash(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// testXML es un CFDI 4.0 de ingreso: emisor EMI010101AAA, receptor
// REC010101AAA, total 1160.00 e IVA 160.00.
const testXML = `<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" Fecha="2026-11-15T10:00:00" Total="1160.00" Moneda="MXN" TipoDeComprobante="I"><c:Emisor Nombre="Emisor" Rfc="EMI010101AAA"/><c:Receptor Nombre="Receptor" Rfc="REC010101AAA"/><c:Conceptos><c:Concepto Descripcion="Servicio" Cantidad="1" ClaveProdServ="81111500"/></c:Conceptos><c:Impuestos><c:Traslados><c:Traslado Impuesto="002" TipoFactor="Tasa" Importe="160.00"/></c:Traslados></c:Impuestos><c:Complemento><t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"/></c:Complemento></c:Comprobante>`

// fake simula Appwrite y guarda lo que recibe.
type fake struct {
	t            *testing.T
	mu           sync.Mutex
	rfc          string
	rowExists    bool
	afterCreate  int  // estado del GET de la fila después de intentar crearla
	storedFiles  bool // la fila guardada referencia los archivos subidos
	listRows     []map[string]any
	createStatus int
	paths        []string
	uploaded     []string
	uploadPerms  [][]string
	deleted      []string
	created      map[string]any
	rows         map[string]map[string]any // filas existentes por $id
	patched      map[string]map[string]any // cuerpo de cada PATCH por $id
}

func (f *fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.paths = append(f.paths, r.Method+" "+r.URL.Path)
	if r.Header.Get("X-Appwrite-Key") != "server" || r.Header.Get("X-Appwrite-Project") != "project" {
		f.t.Errorf("credenciales incorrectas en %s", r.URL.Path)
	}
	rowPrefix := "/tablesdb/miconta/tables/facturas/rows/"
	switch {
	case r.Method == "GET" && r.URL.Path == "/users/u1/prefs":
		json.NewEncoder(w).Encode(map[string]any{"rfc": f.rfc, "apiToken": map[string]string{"hash": hexHash("secreto_1"), "creado": "2026-12-01"}})
	case r.Method == "GET" && strings.HasPrefix(r.URL.Path, rowPrefix) && f.rows != nil:
		row, ok := f.rows[strings.TrimPrefix(r.URL.Path, rowPrefix)]
		if !ok {
			w.WriteHeader(404)
			w.Write([]byte(`{"message":"not found"}`))
			return
		}
		json.NewEncoder(w).Encode(row)
	case r.Method == "PATCH" && strings.HasPrefix(r.URL.Path, rowPrefix):
		var body map[string]any
		json.NewDecoder(r.Body).Decode(&body)
		if f.patched == nil {
			f.patched = map[string]map[string]any{}
		}
		f.patched[strings.TrimPrefix(r.URL.Path, rowPrefix)] = body
		json.NewEncoder(w).Encode(map[string]any{})
	case r.Method == "GET" && strings.HasPrefix(r.URL.Path, rowPrefix):
		if f.created != nil && f.afterCreate != 0 {
			if f.afterCreate != 200 {
				w.WriteHeader(f.afterCreate)
				w.Write([]byte(`{}`))
				return
			}
			var attachments []map[string]string
			if f.storedFiles {
				for _, id := range f.uploaded {
					attachments = append(attachments, map[string]string{"id": id})
				}
			} else {
				attachments = append(attachments, map[string]string{"id": "previo"})
			}
			payload, _ := json.Marshal(map[string]any{"attachments": attachments})
			json.NewEncoder(w).Encode(map[string]any{"$id": strings.TrimPrefix(r.URL.Path, rowPrefix), "payload": string(payload)})
			return
		}
		if f.rowExists {
			json.NewEncoder(w).Encode(map[string]any{"$id": strings.TrimPrefix(r.URL.Path, rowPrefix)})
			return
		}
		w.WriteHeader(404)
		w.Write([]byte(`{"message":"not found"}`))
	case r.Method == "GET" && r.URL.Path == "/tablesdb/miconta/tables/facturas/rows":
		queries := r.URL.Query()["queries[]"]
		if !slices.Contains(queries, `{"attribute":"month","method":"equal","values":["2026-11"]}`) {
			f.t.Errorf("consulta sin filtro de mes: %v", queries)
		}
		rows := f.listRows
		if slices.ContainsFunc(queries, func(q string) bool { return strings.Contains(q, "cursorAfter") }) {
			rows = nil
		}
		json.NewEncoder(w).Encode(map[string]any{"total": len(rows), "rows": rows})
	case r.Method == "POST" && r.URL.Path == "/storage/buckets/comprobantes/files":
		if err := r.ParseMultipartForm(32 << 20); err != nil {
			f.t.Fatalf("multipart inválido: %v", err)
		}
		if r.FormValue("fileId") != "unique()" {
			f.t.Error("fileId debe ser unique()")
		}
		f.uploadPerms = append(f.uploadPerms, r.MultipartForm.Value["permissions[]"])
		id := fmt.Sprintf("file%d", len(f.uploaded)+1)
		f.uploaded = append(f.uploaded, id)
		w.WriteHeader(201)
		json.NewEncoder(w).Encode(map[string]string{"$id": id})
	case r.Method == "DELETE" && strings.HasPrefix(r.URL.Path, "/storage/buckets/comprobantes/files/"):
		f.deleted = append(f.deleted, strings.TrimPrefix(r.URL.Path, "/storage/buckets/comprobantes/files/"))
		w.WriteHeader(204)
	case r.Method == "POST" && r.URL.Path == "/tablesdb/miconta/tables/facturas/rows":
		json.NewDecoder(r.Body).Decode(&f.created)
		status := f.createStatus
		if status == 0 {
			status = 201
		}
		w.WriteHeader(status)
		w.Write([]byte(`{}`))
	default:
		f.t.Errorf("ruta inesperada: %s %s", r.Method, r.URL.Path)
		w.WriteHeader(500)
	}
}

func newFake(t *testing.T) (*fake, client, func()) {
	f := &fake{t: t, rfc: " emi010101aaa "}
	svc := httptest.NewServer(f)
	return f, client{svc.URL, "project", "server", svc.Client()}, svc.Close
}

var goodToken = map[string]string{"authorization": "Bearer mc_u1_secreto_1"}

func uploadBody(t *testing.T, fields map[string]string, pdf bool) (string, []byte) {
	return uploadXML(t, testXML, fields, pdf)
}

func uploadXML(t *testing.T, xml string, fields map[string]string, pdf bool) (string, []byte) {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("xml", "factura.xml")
	io.WriteString(fw, xml)
	if pdf {
		fw, _ = mw.CreateFormFile("pdf", "factura.pdf")
		io.WriteString(fw, "%PDF-1.4 contenido")
	}
	for k, v := range fields {
		mw.WriteField(k, v)
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	return mw.FormDataContentType(), buf.Bytes()
}

func post(t *testing.T, c client, fields map[string]string, pdf bool) (int, map[string]any) {
	ct, body := uploadBody(t, fields, pdf)
	headers := map[string]string{"authorization": goodToken["authorization"], "content-type": ct}
	status, out := handle(c, "POST", headers, map[string]string{}, body)
	return status, toMap(t, out)
}

func toMap(t *testing.T, v any) map[string]any {
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("respuesta no serializable: %v", err)
	}
	var m map[string]any
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	if err := d.Decode(&m); err != nil {
		t.Fatal(err)
	}
	return m
}

func ownPerms(id string) []string {
	return []string{`read("user:` + id + `")`, `update("user:` + id + `")`, `delete("user:` + id + `")`}
}

func TestRejectsBadToken(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	ct, body := uploadBody(t, nil, false)
	status, out := handle(c, "POST", map[string]string{"authorization": "Bearer mc_u1_otro", "content-type": ct}, nil, body)
	if status != 401 || toMap(t, out)["error"] != "Token inválido." {
		t.Fatalf("status %d, %v", status, out)
	}
	if !slices.Equal(f.paths, []string{"GET /users/u1/prefs"}) {
		t.Fatalf("rutas: %v", f.paths)
	}
}

func TestCreatesSale(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	status, out := post(t, c, map[string]string{"uuid": strings.ToLower(testUUID) + " ", "origen": "gmail", "gmail_message_id": "m1"}, true)
	if status != 201 || out["status"] != "created" || out["total"] != json.Number("1160.00") || out["uuid"] != testUUID {
		t.Fatalf("status %d, %v", status, out)
	}
	wantID := hexHash("u1|" + testUUID)[:36]
	if f.created["rowId"] != wantID || out["id"] != wantID {
		t.Fatalf("rowId %v, id %v; se esperaba %s", f.created["rowId"], out["id"], wantID)
	}
	data := f.created["data"].(map[string]any)
	if data["direction"] != "venta" || data["payment"] != "cobrada" || data["month"] != "2026-11" || data["issued"] != "2026-11-15" {
		t.Fatalf("data: %v", data)
	}
	var perms []string
	for _, p := range f.created["permissions"].([]any) {
		perms = append(perms, p.(string))
	}
	if !slices.Equal(perms, ownPerms("u1")) {
		t.Fatalf("permisos de la fila: %v", perms)
	}
	if len(f.uploaded) != 2 {
		t.Fatalf("archivos subidos: %v", f.uploaded)
	}
	for _, p := range f.uploadPerms {
		if !slices.Equal(p, ownPerms("u1")) {
			t.Fatalf("permisos del archivo: %v", p)
		}
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(data["payload"].(string)), &payload); err != nil {
		t.Fatal(err)
	}
	fuente := payload["fuente"].(map[string]any)
	if payload["platform"] != "Por revisar" || payload["category"] != "Por revisar" || payload["general"] != false ||
		fuente["origen"] != "gmail" || fuente["gmailMessageId"] != "m1" || fuente["recibido"] == "" ||
		payload["uuid"] != testUUID || payload["total"] != "1160.00" || payload["lines"] == nil {
		t.Fatalf("payload: %v", payload)
	}
	attachments := payload["attachments"].([]any)
	if len(attachments) != 2 || attachments[0].(map[string]any)["type"] != "XML" || attachments[1].(map[string]any)["type"] != "PDF" ||
		attachments[0].(map[string]any)["id"] != "file1" || attachments[0].(map[string]any)["name"] != "factura.xml" {
		t.Fatalf("adjuntos: %v", attachments)
	}
}

func TestPurchaseDirection(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rfc = "rec010101aaa"
	status, _ := post(t, c, nil, false)
	data := f.created["data"].(map[string]any)
	if status != 201 || data["direction"] != "compra" || data["payment"] != "cobrada" || len(f.uploaded) != 1 {
		t.Fatalf("status %d, data %v, archivos %v", status, data, f.uploaded)
	}
}

func TestUnknownRFC(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rfc = "OTR010101AAA"
	status, out := post(t, c, nil, true)
	if status != 422 || out["error"] != "Esta factura no está emitida ni recibida por tu RFC." || len(f.uploaded) != 0 || f.created != nil {
		t.Fatalf("status %d, %v, archivos %v", status, out, f.uploaded)
	}
}

func TestEmptyRFCNeverMatches(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rfc = "  "
	if status, _ := post(t, c, nil, false); status != 422 || len(f.uploaded) != 0 {
		t.Fatalf("status %d", status)
	}
}

func TestUUIDMismatch(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	status, out := post(t, c, map[string]string{"uuid": "BBBBBBBB-AAAA-AAAA-AAAA-AAAAAAAAAAAA"}, false)
	if status != 422 || out["error"] != "El UUID no coincide con el XML." || len(f.uploaded) != 0 {
		t.Fatalf("status %d, %v", status, out)
	}
}

func TestDuplicateByRowID(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rowExists = true
	status, out := post(t, c, nil, true)
	if status != 200 || out["status"] != "duplicate" || out["id"] != hexHash("u1|" + testUUID)[:36] || len(f.uploaded) != 0 || f.created != nil {
		t.Fatalf("status %d, %v, archivos %v", status, out, f.uploaded)
	}
}

func manualRow(id, owner string) map[string]any {
	payload, _ := json.Marshal(map[string]any{"uuid": "", "issued": "2026-11-15", "total": "1160",
		"issuer": map[string]string{"rfc": "emi010101aaa"}, "receiver": map[string]string{"rfc": "REC010101AAA"}})
	return map[string]any{"$id": id, "$permissions": ownPerms(owner), "month": "2026-11", "issued": "2026-11-15", "payload": string(payload)}
}

func TestDuplicateManualPDF(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.listRows = []map[string]any{manualRow("ajena", "otro"), manualRow("manual1", "u1")}
	status, out := post(t, c, nil, true)
	if status != 200 || out["status"] != "duplicate" || out["id"] != "manual1" || len(f.uploaded) != 0 || f.created != nil {
		t.Fatalf("status %d, %v", status, out)
	}
}

func TestManualDuplicateOfOtherUserIgnored(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.listRows = []map[string]any{manualRow("ajena", "otro")}
	status, out := post(t, c, nil, false)
	if status != 201 || out["status"] != "created" {
		t.Fatalf("status %d, %v", status, out)
	}
}

func TestCleansFilesOnRowFailure(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.createStatus = 500
	status, out := post(t, c, nil, true)
	if status != 500 || out["error"] == nil {
		t.Fatalf("status %d, %v", status, out)
	}
	if len(f.uploaded) != 2 || !slices.Equal(f.deleted, f.uploaded) {
		t.Fatalf("subidos %v, borrados %v", f.uploaded, f.deleted)
	}
}

func TestRowConflictIsDuplicate(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.createStatus = 409
	status, out := post(t, c, nil, false)
	if status != 200 || out["status"] != "duplicate" {
		t.Fatalf("status %d, %v", status, out)
	}
}

func TestGetByUUID(t *testing.T) {
	for _, exists := range []bool{true, false} {
		f, c, done := newFake(t)
		f.rowExists = exists
		status, out := handle(c, "GET", goodToken, map[string]string{"uuid": strings.ToLower(testUUID)}, nil)
		m := toMap(t, out)
		wantPath := "GET /tablesdb/miconta/tables/facturas/rows/" + hexHash("u1|" + testUUID)[:36]
		if !slices.Contains(f.paths, wantPath) {
			t.Fatalf("rutas: %v", f.paths)
		}
		if exists && (status != 200 || m["status"] != "exists" || m["uuid"] != testUUID) {
			t.Fatalf("status %d, %v", status, m)
		}
		if !exists && (status != 404 || m["status"] != "not_found") {
			t.Fatalf("status %d, %v", status, m)
		}
		done()
	}
}

func TestOtherMethodsRejected(t *testing.T) {
	_, c, done := newFake(t)
	defer done()
	if status, _ := handle(c, "DELETE", goodToken, nil, nil); status != 405 {
		t.Fatalf("status %d", status)
	}
}

func TestLostResponseKeepsStoredRow(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.createStatus, f.afterCreate, f.storedFiles = 500, 200, true
	status, out := post(t, c, nil, true)
	if status != 201 || out["status"] != "created" || out["total"] != json.Number("1160.00") || len(f.deleted) != 0 {
		t.Fatalf("status %d, %v, borrados %v", status, out, f.deleted)
	}
}

func TestRowCheckFailureKeepsFiles(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.createStatus, f.afterCreate = 500, 503
	status, out := post(t, c, nil, true)
	if status != 500 || out["error"] == nil || len(f.uploaded) != 2 || len(f.deleted) != 0 {
		t.Fatalf("status %d, %v, borrados %v", status, out, f.deleted)
	}
}

func TestRowCheckNotFoundCleansFiles(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.createStatus, f.afterCreate = 500, 404
	status, _ := post(t, c, nil, true)
	if status != 500 || len(f.uploaded) != 2 || !slices.Equal(f.deleted, f.uploaded) {
		t.Fatalf("status %d, subidos %v, borrados %v", status, f.uploaded, f.deleted)
	}
}

func TestRowStoredByAnotherCopyIsDuplicate(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.createStatus, f.afterCreate = 500, 200
	status, out := post(t, c, nil, false)
	if status != 200 || out["status"] != "duplicate" || !slices.Equal(f.deleted, f.uploaded) {
		t.Fatalf("status %d, %v, borrados %v", status, out, f.deleted)
	}
}

func TestInvalidXMLReturnsParserError(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	ct, body := uploadXML(t, "<cfdi/>", nil, true)
	status, out := handle(c, "POST", map[string]string{"authorization": goodToken["authorization"], "content-type": ct}, nil, body)
	_, want := parse([]byte("<cfdi/>"))
	if status != 422 || toMap(t, out)["error"] != want.Error() || len(f.uploaded) != 0 || f.created != nil {
		t.Fatalf("status %d, %v", status, out)
	}
}

func TestIsAPIPath(t *testing.T) {
	for path, want := range map[string]bool{
		"/api/v1/facturas": true, "/api/v1/facturas/": true,
		"/": false, "": false, "/api/v1/facturas/x": false, "/api/v1": false, "/API/v1/facturas": false,
	} {
		if isAPIPath(path) != want {
			t.Errorf("isAPIPath(%q) debía ser %v", path, want)
		}
	}
}

func postXML(t *testing.T, c client, xml string) (int, map[string]any) {
	ct, body := uploadXML(t, xml, nil, false)
	headers := map[string]string{"authorization": goodToken["authorization"], "content-type": ct}
	status, out := handle(c, "POST", headers, map[string]string{}, body)
	return status, toMap(t, out)
}

func storedPayload(t *testing.T, f *fake) (map[string]any, map[string]any) {
	data := f.created["data"].(map[string]any)
	var payload map[string]any
	if err := json.Unmarshal([]byte(data["payload"].(string)), &payload); err != nil {
		t.Fatal(err)
	}
	return data, payload
}

func TestAPIStoresPaymentPUE(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rfc = "rec010101aaa"
	status, _ := postXML(t, c, strings.Replace(testXML, `Moneda="MXN"`, `Moneda="MXN" MetodoPago="PUE"`, 1))
	data, payload := storedPayload(t, f)
	if status != 201 || data["direction"] != "compra" || data["payment"] != "cobrada" || payload["paidOn"] != "2026-11-15" || payload["paymentMethod"] != "PUE" {
		t.Fatalf("status %d, data %v, payload %v", status, data, payload)
	}
}

func TestAPIStoresPaymentPPD(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	status, _ := postXML(t, c, strings.Replace(testXML, `Moneda="MXN"`, `Moneda="USD" MetodoPago="PPD" TipoCambio="17.250000"`, 1))
	data, payload := storedPayload(t, f)
	if _, has := payload["paidOn"]; status != 201 || data["direction"] != "venta" || data["payment"] != "abierta" || has || payload["paymentMethod"] != "PPD" || payload["exchangeRate"] != "17.250000" {
		t.Fatalf("status %d, data %v, payload %v", status, data, payload)
	}
}

const (
	docA = "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA"
	docB = "BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB"
	docD = "DDDDDDDD-DDDD-DDDD-DDDD-DDDDDDDDDDDD"
)

// paymentXML es un complemento de pago con el documento A liquidado, el B en
// su segunda parcialidad y el D liquidado.
var paymentXML = strings.Replace(samplePayment, `</p:Pago>`, `<p:DoctoRelacionado IdDocumento="dddddddd-dddd-dddd-dddd-dddddddddddd" NumParcialidad="1" ImpSaldoInsoluto="0"/></p:Pago>`, 1)

func existingRow(uuid string) map[string]any {
	payload, _ := json.Marshal(map[string]any{"uuid": uuid, "issued": "2026-10-31", "total": "1160.00", "paymentMethod": "PPD",
		"attachments": []map[string]string{{"id": "orig", "name": "factura.xml", "type": "XML"}}})
	return map[string]any{"$id": hexHash("u1|" + uuid)[:36], "payment": "abierta", "payload": string(payload)}
}

func strings2(v any) []string {
	out := []string{}
	for _, item := range v.([]any) {
		out = append(out, item.(string))
	}
	return out
}

func postPayment(t *testing.T, c client, pdf bool) (int, map[string]any) {
	ct, body := uploadXML(t, paymentXML, nil, pdf)
	headers := map[string]string{"authorization": goodToken["authorization"], "content-type": ct}
	status, out := handle(c, "POST", headers, map[string]string{}, body)
	return status, toMap(t, out)
}

func TestPaymentApplied(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rows = map[string]map[string]any{}
	for _, uuid := range []string{docA, docB} {
		f.rows[hexHash("u1|" + uuid)[:36]] = existingRow(uuid)
	}
	status, out := postPayment(t, c, true)
	if status != 200 || out["status"] != "applied" || out["uuid"] != "CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC" ||
		!slices.Equal(strings2(out["applied"]), []string{docA}) || !slices.Equal(strings2(out["partial"]), []string{docB}) ||
		!slices.Equal(strings2(out["missing"]), []string{docD}) {
		t.Fatalf("status %d, %v", status, out)
	}
	if len(f.uploaded) != 1 || !slices.Equal(f.uploadPerms[0], ownPerms("u1")) || f.created != nil {
		t.Fatalf("archivos %v, permisos %v, fila creada %v", f.uploaded, f.uploadPerms, f.created)
	}
	idA := hexHash("u1|" + docA)[:36]
	if len(f.patched) != 1 || f.patched[idA] == nil {
		t.Fatalf("filas actualizadas: %v", f.patched)
	}
	data := f.patched[idA]["data"].(map[string]any)
	var payload map[string]any
	if err := json.Unmarshal([]byte(data["payload"].(string)), &payload); err != nil {
		t.Fatal(err)
	}
	attachments := payload["attachments"].([]any)
	last := attachments[len(attachments)-1].(map[string]any)
	if data["payment"] != "cobrada" || payload["paidOn"] != "2026-11-20" || payload["total"] != "1160.00" || len(attachments) != 2 ||
		last["id"] != "file1" || last["type"] != "XML" || last["name"] != "complemento-cccccccc.xml" {
		t.Fatalf("data %v, payload %v", data, payload)
	}
}

func TestPaymentWithoutInvoices(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rows = map[string]map[string]any{}
	status, out := postPayment(t, c, false)
	if status != 422 || out["error"] != "Primero carga la factura "+docA+", "+docB+", "+docD+"." || len(f.uploaded) != 0 || f.patched != nil {
		t.Fatalf("status %d, %v, archivos %v", status, out, f.uploaded)
	}
}

func TestPaymentOnlyPartialUploadsNothing(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rows = map[string]map[string]any{hexHash("u1|" + docB)[:36]: existingRow(docB)}
	status, out := postPayment(t, c, false)
	if status != 200 || out["status"] != "applied" || len(strings2(out["applied"])) != 0 ||
		!slices.Equal(strings2(out["partial"]), []string{docB}) || len(f.uploaded) != 0 || f.patched != nil {
		t.Fatalf("status %d, %v, archivos %v", status, out, f.uploaded)
	}
}

func TestPaymentLatestDateWins(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.rows = map[string]map[string]any{hexHash("u1|" + docA)[:36]: existingRow(docA)}
	xml := strings.Replace(samplePayment, `</p:Pagos>`, `<p:Pago FechaPago="2026-10-01T08:00:00" Monto="1"><p:DoctoRelacionado IdDocumento="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" NumParcialidad="2" ImpSaldoInsoluto="5"/></p:Pago></p:Pagos>`, 1)
	ct, body := uploadXML(t, xml, nil, false)
	status, out := handle(c, "POST", map[string]string{"authorization": goodToken["authorization"], "content-type": ct}, nil, body)
	m := toMap(t, out)
	if status != 200 || !slices.Equal(strings2(m["applied"]), []string{docA}) {
		t.Fatalf("status %d, %v", status, m)
	}
}

func TestPaymentAlreadyAttachedIsNotUploadedAgain(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	row := existingRow(docA)
	payload, _ := json.Marshal(map[string]any{"uuid": docA, "paidOn": "2026-11-20",
		"attachments": []map[string]string{{"id": "prev", "name": "complemento-cccccccc.xml", "type": "XML"}}})
	row["payload"] = string(payload)
	f.rows = map[string]map[string]any{hexHash("u1|" + docA)[:36]: row}
	status, out := postPayment(t, c, false)
	if status != 200 || !slices.Equal(strings2(out["applied"]), []string{docA}) || len(f.uploaded) != 0 {
		t.Fatalf("status %d, %v, archivos %v", status, out, f.uploaded)
	}
	data := f.patched[hexHash("u1|" + docA)[:36]]["data"].(map[string]any)
	var stored map[string]any
	json.Unmarshal([]byte(data["payload"].(string)), &stored)
	if len(stored["attachments"].([]any)) != 1 || data["payment"] != "cobrada" {
		t.Fatalf("data %v", data)
	}
}
