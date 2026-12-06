package handler

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"strings"
)

const (
	maxXML   = 1048576
	maxPDF   = 10485760
	maxField = 4096
)

// upload es la factura recibida: el XML es obligatorio y el PDF opcional.
type upload struct {
	XML     []byte
	PDF     []byte
	PDFName string
	XMLName string
	UUID    string
	Origen  string
	GmailID string
}

// readToken extrae el usuario y el secreto de un token mc_<userId>_<secreto>.
// Las llaves de headers vienen en minúsculas; authorization gana sobre x-api-key.
func readToken(headers map[string]string) (userID, secret string, ok bool) {
	raw := ""
	auth := strings.TrimSpace(headers["authorization"])
	if len(auth) >= 7 && strings.EqualFold(auth[:7], "bearer ") {
		raw = strings.TrimSpace(auth[7:])
	} else {
		raw = strings.TrimSpace(headers["x-api-key"])
	}
	rest, found := strings.CutPrefix(raw, "mc_")
	if !found {
		return "", "", false
	}
	userID, secret, found = strings.Cut(rest, "_")
	if !found || userID == "" || secret == "" {
		return "", "", false
	}
	return userID, secret, true
}

// readUpload interpreta la petición. Devuelve un estado HTTP distinto de cero
// y un error en español cuando la petición no es válida.
func readUpload(contentType string, body []byte) (upload, int, error) {
	mt, params, err := mime.ParseMediaType(contentType)
	if err != nil {
		return upload{}, 415, errors.New("Content-Type no soportado: usa multipart/form-data o application/json")
	}
	switch strings.ToLower(mt) {
	case "multipart/form-data":
		return readMultipart(params["boundary"], body)
	case "application/json":
		return readJSON(body)
	}
	return upload{}, 415, errors.New("Content-Type no soportado: usa multipart/form-data o application/json")
}

func readMultipart(boundary string, body []byte) (upload, int, error) {
	var up upload
	if boundary == "" {
		return up, 422, errors.New("Falta el límite (boundary) del multipart")
	}
	// Appwrite pasa el header content-type a minúsculas, pero el cuerpo conserva
	// el boundary original: si coinciden sin distinguir mayúsculas, usa el del cuerpo.
	first, _, _ := bytes.Cut(body, []byte("\n"))
	if line, ok := strings.CutPrefix(strings.TrimSuffix(string(first), "\r"), "--"); ok && strings.EqualFold(line, boundary) {
		boundary = line
	}
	mr := multipart.NewReader(bytes.NewReader(body), boundary)
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return up, 422, errors.New("El multipart es inválido")
		}
		name := part.FormName()
		limit := int64(maxField)
		switch name {
		case "xml":
			limit = maxXML
		case "pdf":
			limit = maxPDF
		case "uuid", "origen", "gmail_message_id":
		default:
			continue
		}
		data, err := io.ReadAll(io.LimitReader(part, limit+1))
		if err != nil {
			return up, 422, errors.New("El multipart es inválido")
		}
		if int64(len(data)) > limit {
			switch name {
			case "xml":
				return up, 413, errors.New("El XML supera el límite de 1 MB")
			case "pdf":
				return up, 413, errors.New("El PDF supera el límite de 10 MB")
			}
			return up, 422, errors.New("El campo " + name + " es demasiado largo")
		}
		switch name {
		case "xml":
			up.XML, up.XMLName = data, nameOr(part.FileName(), "factura.xml")
		case "pdf":
			up.PDF, up.PDFName = data, nameOr(part.FileName(), "factura.pdf")
		case "uuid":
			up.UUID = string(data)
		case "origen":
			up.Origen = string(data)
		case "gmail_message_id":
			up.GmailID = string(data)
		}
	}
	return finish(up)
}

func readJSON(body []byte) (upload, int, error) {
	var in struct {
		XML     string `json:"xml_base64"`
		PDF     string `json:"pdf_base64"`
		UUID    string `json:"uuid"`
		Origen  string `json:"origen"`
		GmailID string `json:"gmail_message_id"`
	}
	var up upload
	if err := json.Unmarshal(body, &in); err != nil {
		return up, 422, errors.New("El JSON es inválido")
	}
	var err error
	if up.XML, err = base64.StdEncoding.DecodeString(in.XML); err != nil {
		return up, 422, errors.New("xml_base64 no es base64 válido")
	}
	if up.PDF, err = base64.StdEncoding.DecodeString(in.PDF); err != nil {
		return up, 422, errors.New("pdf_base64 no es base64 válido")
	}
	if len(up.XML) > maxXML {
		return up, 413, errors.New("El XML supera el límite de 1 MB")
	}
	if len(up.PDF) > maxPDF {
		return up, 413, errors.New("El PDF supera el límite de 10 MB")
	}
	up.XMLName, up.PDFName = "factura.xml", "factura.pdf"
	up.UUID, up.Origen, up.GmailID = in.UUID, in.Origen, in.GmailID
	return finish(up)
}

// finish valida lo que es común a ambos formatos.
func finish(up upload) (upload, int, error) {
	if len(up.XML) == 0 {
		return up, 422, errors.New("Falta el XML de la factura")
	}
	if len(up.PDF) > 0 && !bytes.HasPrefix(up.PDF, []byte("%PDF-")) {
		return up, 422, errors.New("El PDF no es válido: no empieza con %PDF-")
	}
	return up, 0, nil
}

func nameOr(name, def string) string {
	if name == "" {
		return def
	}
	return name
}
