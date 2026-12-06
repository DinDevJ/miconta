package handler

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"io"
	"math/big"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/open-runtimes/types-for-go/v4/openruntimes"
)

const (
	rowsPath   = "/tablesdb/miconta/tables/facturas/rows"
	filesPath  = "/storage/buckets/comprobantes/files"
	pageSize   = 100
	maxPages   = 50
	publicRFC  = "XAXX010101000"
	porRevisar = "Por revisar"
)

var (
	invalidToken = failure{"Token inválido."}
	hexHash64    = regexp.MustCompile(`^[0-9a-f]{64}$`)
	isoDate      = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
)

type client struct {
	endpoint, project, key string
	http                   *http.Client
}

type failure struct {
	Error string `json:"error"`
}

type party struct {
	RFC string `json:"rfc"`
}

// fiscal son los campos del CFDI que la función necesita revisar.
type fiscal struct {
	UUID     string `json:"uuid"`
	Issued   string `json:"issued"`
	Total    string `json:"total"`
	Type     string `json:"cfdiType"`
	Issuer   party  `json:"issuer"`
	Receiver party  `json:"receiver"`
}

type attachment struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Type string `json:"type"`
}

// call hace una petición a Appwrite con la clave de la función. Devuelve el
// estado HTTP, o 502 si no hubo respuesta o no se pudo leer.
func (c client) call(method, path, contentType string, body io.Reader, out any) int {
	if body == nil {
		body = http.NoBody
	}
	req, err := http.NewRequest(method, c.endpoint+path, body)
	if err != nil {
		return 500
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	req.Header.Set("X-Appwrite-Project", c.project)
	req.Header.Set("X-Appwrite-Key", c.key)
	res, err := c.http.Do(req)
	if err != nil {
		return 502
	}
	defer res.Body.Close()
	if res.StatusCode >= 200 && res.StatusCode < 300 && out != nil {
		if err := json.NewDecoder(io.LimitReader(res.Body, 32<<20)).Decode(out); err != nil {
			return 502
		}
	}
	return res.StatusCode
}

func (c client) callJSON(method, path string, in, out any) int {
	raw, err := json.Marshal(in)
	if err != nil {
		return 500
	}
	return c.call(method, path, "application/json", bytes.NewReader(raw), out)
}

func sha256hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func rowID(userID, uuid string) string {
	return sha256hex(userID + "|" + uuid)[:36]
}

func normalize(s string) string {
	return strings.ToUpper(strings.TrimSpace(s))
}

func permissions(userID string) []string {
	role := `("user:` + userID + `")`
	return []string{"read" + role, "update" + role, "delete" + role}
}

// verify lee las preferencias del usuario y valida el secreto del token.
// Devuelve el RFC del usuario, o un estado de error distinto de cero.
func (c client) verify(userID, secret string) (string, int, any) {
	var prefs struct {
		RFC      json.RawMessage `json:"rfc"`
		APIToken json.RawMessage `json:"apiToken"`
	}
	status := c.call("GET", "/users/"+url.PathEscape(userID)+"/prefs", "", nil, &prefs)
	if status >= 500 {
		return "", 502, failure{"No se pudo verificar el token."}
	}
	if status != 200 {
		return "", 401, invalidToken
	}
	var token struct {
		Hash string `json:"hash"`
	}
	if json.Unmarshal(prefs.APIToken, &token) != nil || !hexHash64.MatchString(token.Hash) {
		return "", 401, invalidToken
	}
	if subtle.ConstantTimeCompare([]byte(sha256hex(secret)), []byte(token.Hash)) != 1 {
		return "", 401, invalidToken
	}
	var rfc string
	if json.Unmarshal(prefs.RFC, &rfc) != nil {
		rfc = ""
	}
	return normalize(rfc), 0, nil
}

func handle(c client, method string, headers, query map[string]string, body []byte) (int, any) {
	if c.key == "" {
		return 500, failure{"La función no tiene una clave de Appwrite configurada."}
	}
	userID, secret, ok := readToken(headers)
	if !ok {
		return 401, invalidToken
	}
	rfc, status, fail := c.verify(userID, secret)
	if status != 0 {
		return status, fail
	}

	if method == "GET" {
		uuid := normalize(query["uuid"])
		if uuid == "" {
			return 422, failure{"Falta el parámetro uuid."}
		}
		id := rowID(userID, uuid)
		switch c.call("GET", rowsPath+"/"+id, "", nil, nil) {
		case 200:
			return 200, map[string]string{"id": id, "uuid": uuid, "status": "exists"}
		case 404:
			return 404, map[string]string{"uuid": uuid, "status": "not_found"}
		}
		return 502, failure{"No se pudo consultar tus facturas."}
	}
	if method != "POST" {
		return 405, failure{"Método no permitido."}
	}

	up, status, err := readUpload(headers["content-type"], body)
	if status != 0 {
		return status, failure{err.Error()}
	}

	// Leer el CFDI con leer-cfdi.
	var execution struct {
		Status int    `json:"responseStatusCode"`
		Body   string `json:"responseBody"`
	}
	in := map[string]any{"body": string(up.XML), "async": false, "method": "POST", "headers": map[string]string{"content-type": "application/xml"}}
	if c.callJSON("POST", "/functions/leer-cfdi/executions", in, &execution) != 201 {
		return 502, failure{"No se pudo leer el CFDI."}
	}
	if execution.Status == 422 {
		var parserErr failure
		if json.Unmarshal([]byte(execution.Body), &parserErr) != nil || parserErr.Error == "" {
			parserErr.Error = "El XML no es un CFDI válido."
		}
		return 422, parserErr
	}
	if execution.Status != 200 {
		return 502, failure{"No se pudo leer el CFDI."}
	}
	var doc map[string]any
	var f fiscal
	decoder := json.NewDecoder(strings.NewReader(execution.Body))
	decoder.UseNumber()
	if decoder.Decode(&doc) != nil || json.Unmarshal([]byte(execution.Body), &f) != nil {
		return 502, failure{"No se pudo leer el CFDI."}
	}
	f.UUID = normalize(f.UUID)
	total, validTotal := new(big.Rat).SetString(f.Total)
	if f.UUID == "" || !isoDate.MatchString(f.Issued) || !validTotal || !json.Valid([]byte(f.Total)) {
		return 422, failure{"El CFDI no tiene UUID, fecha o total válidos."}
	}
	if given := normalize(up.UUID); given != "" && given != f.UUID {
		return 422, failure{"El UUID no coincide con el XML."}
	}

	// Dirección según el RFC del usuario.
	var direction string
	switch {
	case rfc != "" && rfc == normalize(f.Issuer.RFC):
		direction = "venta"
	case rfc != "" && rfc == normalize(f.Receiver.RFC):
		direction = "compra"
	default:
		return 422, failure{"Esta factura no está emitida ni recibida por tu RFC."}
	}

	// Duplicado exacto por rowId.
	id := rowID(userID, f.UUID)
	switch c.call("GET", rowsPath+"/"+id, "", nil, nil) {
	case 200:
		return 200, map[string]string{"id": id, "uuid": f.UUID, "status": "duplicate"}
	case 404:
	default:
		return 502, failure{"No se pudo consultar tus facturas."}
	}

	// Duplicado de una captura manual (solo PDF) del mismo usuario.
	month := f.Issued[:7]
	manual, status := c.findManual(userID, month, f, total)
	if status != 0 {
		return status, failure{"No se pudo consultar tus facturas."}
	}
	if manual != "" {
		return 200, map[string]string{"id": manual, "uuid": f.UUID, "status": "duplicate"}
	}

	// Subir los archivos.
	perms := permissions(userID)
	var files []attachment
	cleanup := func() {
		for _, file := range files {
			c.call("DELETE", filesPath+"/"+url.PathEscape(file.ID), "", nil, nil)
		}
	}
	for _, item := range []struct {
		kind, name string
		data       []byte
	}{{"XML", up.XMLName, up.XML}, {"PDF", up.PDFName, up.PDF}} {
		if len(item.data) == 0 {
			continue
		}
		fileID, ok := c.upload(item.name, item.data, perms)
		if !ok {
			cleanup()
			return 502, failure{"No se pudieron guardar los archivos."}
		}
		files = append(files, attachment{fileID, item.name, item.kind})
	}

	// Crear la fila.
	payment := "na"
	if direction == "venta" && f.Type == "I" {
		payment = "abierta"
	}
	doc["platform"] = porRevisar
	doc["category"] = porRevisar
	doc["general"] = normalize(f.Receiver.RFC) == publicRFC
	doc["attachments"] = files
	doc["fuente"] = map[string]string{"origen": up.Origen, "gmailMessageId": up.GmailID, "recibido": time.Now().UTC().Format(time.RFC3339)}
	payload, err := json.Marshal(doc)
	if err != nil {
		cleanup()
		return 500, failure{"No se pudo guardar la factura."}
	}
	row := map[string]any{
		"rowId":       id,
		"permissions": perms,
		"data": map[string]any{
			"month":     month,
			"issued":    f.Issued,
			"direction": direction,
			"payment":   payment,
			"payload":   string(payload),
		},
	}
	switch c.callJSON("POST", rowsPath, row, nil) {
	case 201:
		return 201, map[string]any{"id": id, "uuid": f.UUID, "status": "created", "total": json.Number(f.Total)}
	case 409:
		cleanup()
		return 200, map[string]string{"id": id, "uuid": f.UUID, "status": "duplicate"}
	}
	// La respuesta pudo perderse después de guardar la fila: se revisa antes
	// de borrar los archivos para no dejarla con adjuntos inexistentes.
	var stored struct {
		Payload string `json:"payload"`
	}
	switch c.call("GET", rowsPath+"/"+id, "", nil, &stored) {
	case 200:
		var existing struct {
			Attachments []attachment `json:"attachments"`
		}
		json.Unmarshal([]byte(stored.Payload), &existing)
		for _, old := range existing.Attachments {
			if slices.ContainsFunc(files, func(file attachment) bool { return file.ID == old.ID }) {
				return 201, map[string]any{"id": id, "uuid": f.UUID, "status": "created", "total": json.Number(f.Total)}
			}
		}
		// La fila existe con otros archivos: llegó antes otra copia.
		cleanup()
		return 200, map[string]string{"id": id, "uuid": f.UUID, "status": "duplicate"}
	case 404:
		cleanup()
	}
	return 500, failure{"No se pudo guardar la factura."}
}

// findManual busca en el mes una factura capturada sin XML (uuid vacío) del
// mismo usuario con los mismos RFC, total y fecha. Devuelve su $id o "".
func (c client) findManual(userID, month string, f fiscal, total *big.Rat) (string, int) {
	owner := `read("user:` + userID + `")`
	issuer, receiver := normalize(f.Issuer.RFC), normalize(f.Receiver.RFC)
	cursor := ""
	for range maxPages {
		params := url.Values{}
		for _, q := range []map[string]any{
			{"method": "equal", "attribute": "month", "values": []string{month}},
			{"method": "orderAsc", "attribute": "$id"},
			{"method": "limit", "values": []int{pageSize}},
		} {
			raw, _ := json.Marshal(q)
			params.Add("queries[]", string(raw))
		}
		if cursor != "" {
			raw, _ := json.Marshal(map[string]any{"method": "cursorAfter", "values": []string{cursor}})
			params.Add("queries[]", string(raw))
		}
		var page struct {
			Rows []struct {
				ID          string   `json:"$id"`
				Permissions []string `json:"$permissions"`
				Payload     string   `json:"payload"`
			} `json:"rows"`
		}
		if c.call("GET", rowsPath+"?"+params.Encode(), "", nil, &page) != 200 {
			return "", 502
		}
		for _, row := range page.Rows {
			if !slices.Contains(row.Permissions, owner) {
				continue
			}
			var p fiscal
			if json.Unmarshal([]byte(row.Payload), &p) != nil || strings.TrimSpace(p.UUID) != "" {
				continue
			}
			other, ok := new(big.Rat).SetString(strings.TrimSpace(p.Total))
			if ok && other.Cmp(total) == 0 && p.Issued == f.Issued &&
				normalize(p.Issuer.RFC) == issuer && normalize(p.Receiver.RFC) == receiver {
				return row.ID, 0
			}
		}
		if len(page.Rows) < pageSize {
			break
		}
		cursor = page.Rows[len(page.Rows)-1].ID
	}
	return "", 0
}

// upload sube un archivo al bucket con los permisos del usuario.
func (c client) upload(name string, data []byte, perms []string) (string, bool) {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	mw.WriteField("fileId", "unique()")
	for _, p := range perms {
		mw.WriteField("permissions[]", p)
	}
	fw, err := mw.CreateFormFile("file", name)
	if err != nil {
		return "", false
	}
	fw.Write(data)
	if mw.Close() != nil {
		return "", false
	}
	var created struct {
		ID string `json:"$id"`
	}
	if c.call("POST", filesPath, mw.FormDataContentType(), &buf, &created) != 201 || created.ID == "" {
		return "", false
	}
	return created.ID, true
}

func Main(ctx openruntimes.Context) openruntimes.Response {
	c := client{
		endpoint: strings.TrimRight(os.Getenv("APPWRITE_FUNCTION_API_ENDPOINT"), "/"),
		project:  os.Getenv("APPWRITE_FUNCTION_PROJECT_ID"),
		key:      ctx.Req.Headers["x-appwrite-key"],
		http:     &http.Client{Timeout: 20 * time.Second},
	}
	status, body := handle(c, strings.ToUpper(ctx.Req.Method), ctx.Req.Headers, ctx.Req.Query, ctx.Req.BodyBinary())
	return ctx.Res.Json(body, ctx.Res.WithStatusCode(status))
}
