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
	// México centro usa UTC−6 todo el año desde que se quitó el horario de verano.
	mexico = time.FixedZone("UTC-6", -6*3600)
	now    = time.Now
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

	PaymentMethod string `json:"paymentMethod"`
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

// tokens indica qué tokens del usuario coinciden con el secreto recibido.
type tokens struct {
	API   bool // apiToken: el de Muse
	Notif bool // notifToken: el del teléfono
}

// matches compara el hash guardado (apiToken o notifToken) con el secreto.
func matches(raw json.RawMessage, secret string) bool {
	var token struct {
		Hash string `json:"hash"`
	}
	if json.Unmarshal(raw, &token) != nil || !hexHash64.MatchString(token.Hash) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(sha256hex(secret)), []byte(token.Hash)) == 1
}

// verifyTokens lee las preferencias del usuario y dice qué tokens coinciden.
// Devuelve el RFC del usuario, o un estado de error distinto de cero.
func (c client) verifyTokens(userID, secret string) (string, tokens, int, any) {
	var prefs struct {
		RFC        json.RawMessage `json:"rfc"`
		APIToken   json.RawMessage `json:"apiToken"`
		NotifToken json.RawMessage `json:"notifToken"`
	}
	status := c.call("GET", "/users/"+url.PathEscape(userID)+"/prefs", "", nil, &prefs)
	if status >= 500 {
		return "", tokens{}, 502, failure{"No se pudo verificar el token."}
	}
	if status != 200 {
		return "", tokens{}, 401, invalidToken
	}
	found := tokens{API: matches(prefs.APIToken, secret), Notif: matches(prefs.NotifToken, secret)}
	if !found.API && !found.Notif {
		return "", tokens{}, 401, invalidToken
	}
	var rfc string
	if json.Unmarshal(prefs.RFC, &rfc) != nil {
		rfc = ""
	}
	return normalize(rfc), found, 0, nil
}

// verify valida el token de Muse (apiToken). El del teléfono no sirve aquí.
// Devuelve el RFC del usuario, o un estado de error distinto de cero.
func (c client) verify(userID, secret string) (string, int, any) {
	rfc, found, status, fail := c.verifyTokens(userID, secret)
	if status != 0 {
		return "", status, fail
	}
	if !found.API {
		return "", 401, invalidToken
	}
	return rfc, 0, nil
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
	if method == "PATCH" {
		return c.setStatus(userID, normalize(query["uuid"]), body)
	}
	if method != "POST" {
		return 405, failure{"Método no permitido."}
	}

	up, status, err := readUpload(headers["content-type"], body)
	if status != 0 {
		return status, failure{err.Error()}
	}

	// Leer el CFDI en proceso, con el mismo analizador de leer-cfdi.
	invoice, err := parse(up.XML)
	if err != nil {
		return 422, failure{err.Error()}
	}
	raw, err := json.Marshal(invoice)
	if err != nil {
		return 502, failure{"No se pudo leer el CFDI."}
	}
	var doc map[string]any
	var f fiscal
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if decoder.Decode(&doc) != nil || json.Unmarshal(raw, &f) != nil {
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
	if invoice.Type == "P" {
		return c.applyPayment(userID, f.UUID, invoice.Payments, up.XML)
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
	var existing struct {
		Payload string `json:"payload"`
	}
	switch c.call("GET", rowsPath+"/"+id, "", nil, &existing) {
	case 200:
		return c.addPDF(userID, id, f.UUID, existing.Payload, up)
	case 404:
	default:
		return 502, failure{"No se pudo consultar tus facturas."}
	}

	// Duplicado de una captura manual (solo PDF) del mismo usuario.
	month := f.Issued[:7]
	manual, manualPayload, status := c.findManual(userID, month, f, total)
	if status != 0 {
		return status, failure{"No se pudo consultar tus facturas."}
	}
	if manual != "" {
		return c.addPDF(userID, manual, f.UUID, manualPayload, up)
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
	payment := "cobrada"
	if f.PaymentMethod == "PPD" {
		payment = "abierta"
	} else {
		doc["paidOn"] = f.Issued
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

// applyPayment marca como cobradas las facturas del usuario que liquida un
// complemento de pago y les adjunta su XML. No crea filas. Si un documento
// aparece en varios pagos, gana la fecha más reciente.
func (c client) applyPayment(userID, uuid string, paid []Payment, xmlData []byte) (int, any) {
	type plan struct {
		date    string
		partial bool
	}
	var order []string
	latest := map[string]plan{}
	for _, p := range paid {
		for _, d := range p.Docs {
			prev, seen := latest[d.UUID]
			if !seen {
				order = append(order, d.UUID)
			}
			if !seen || p.Date > prev.date || (p.Date == prev.date && d.Partial) {
				latest[d.UUID] = plan{p.Date, d.Partial}
			}
		}
	}

	type stored struct {
		id      string
		payload map[string]any
	}
	applied, missing, partial := []string{}, []string{}, []string{}
	var rows []stored
	for _, doc := range order {
		id := rowID(userID, doc)
		var row struct {
			Payload string `json:"payload"`
		}
		switch c.call("GET", rowsPath+"/"+id, "", nil, &row) {
		case 200:
		case 404:
			missing = append(missing, doc)
			continue
		default:
			return 502, failure{"No se pudo consultar tus facturas."}
		}
		if latest[doc].partial {
			partial = append(partial, doc)
			continue
		}
		var payload map[string]any
		decoder := json.NewDecoder(strings.NewReader(row.Payload))
		decoder.UseNumber()
		if decoder.Decode(&payload) != nil || payload == nil {
			return 502, failure{"No se pudo leer una de tus facturas."}
		}
		applied = append(applied, doc)
		rows = append(rows, stored{id, payload})
	}
	if len(applied) == 0 && len(partial) == 0 {
		return 422, failure{"Primero carga la factura " + strings.Join(missing, ", ") + "."}
	}

	// El XML se sube una sola vez y solo si alguna factura aún no lo tiene.
	name := "complemento-" + strings.ToLower(uuid[:8]) + ".xml"
	hasFile := func(payload map[string]any) bool {
		list, _ := payload["attachments"].([]any)
		return slices.ContainsFunc(list, func(item any) bool {
			file, _ := item.(map[string]any)
			return file["name"] == name
		})
	}
	var file *attachment
	for _, row := range rows {
		if hasFile(row.payload) {
			continue
		}
		fileID, ok := c.upload(name, xmlData, permissions(userID))
		if !ok {
			return 502, failure{"No se pudieron guardar los archivos."}
		}
		file = &attachment{fileID, name, "XML"}
		break
	}

	updated := 0
	for i, row := range rows {
		row.payload["paidOn"] = latest[applied[i]].date
		if file != nil && !hasFile(row.payload) {
			list, _ := row.payload["attachments"].([]any)
			row.payload["attachments"] = append(list, *file)
		}
		raw, err := json.Marshal(row.payload)
		if err == nil && c.callJSON("PATCH", rowsPath+"/"+row.id, map[string]any{"data": map[string]any{"payment": "cobrada", "payload": string(raw)}}, nil) == 200 {
			updated++
			continue
		}
		if updated == 0 && file != nil {
			c.call("DELETE", filesPath+"/"+url.PathEscape(file.ID), "", nil, nil)
		}
		return 502, failure{"No se pudieron actualizar tus facturas."}
	}
	return 200, map[string]any{"status": "applied", "uuid": uuid, "applied": applied, "missing": missing, "partial": partial}
}

// findManual busca en el mes una factura capturada sin XML (uuid vacío) del
// mismo usuario con los mismos RFC, total y fecha. Devuelve su $id y su
// payload, o "" si no la encuentra.
func (c client) findManual(userID, month string, f fiscal, total *big.Rat) (string, string, int) {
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
			return "", "", 502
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
				return row.ID, row.Payload, 0
			}
		}
		if len(page.Rows) < pageSize {
			break
		}
		cursor = page.Rows[len(page.Rows)-1].ID
	}
	return "", "", 0
}

// readPayload decodifica el payload de una fila conservando los números tal
// como están guardados.
func readPayload(raw string) (map[string]any, bool) {
	var payload map[string]any
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.UseNumber()
	if decoder.Decode(&payload) != nil || payload == nil {
		return nil, false
	}
	return payload, true
}

// savePayload reemplaza solo el payload de una fila.
func (c client) savePayload(id string, payload map[string]any) bool {
	raw, err := json.Marshal(payload)
	return err == nil && c.callJSON("PATCH", rowsPath+"/"+id, map[string]any{"data": map[string]any{"payload": string(raw)}}, nil) == 200
}

// addPDF responde a una factura que ya existe: si la petición trae PDF y la
// fila no tiene ninguno, lo sube con los permisos del dueño y lo adjunta.
// En cualquier otro caso es un duplicado y no cambia nada.
func (c client) addPDF(userID, id, uuid, stored string, up upload) (int, any) {
	duplicate := map[string]string{"id": id, "uuid": uuid, "status": "duplicate"}
	if len(up.PDF) == 0 {
		return 200, duplicate
	}
	payload, ok := readPayload(stored)
	if !ok {
		// Un payload ilegible no se toca: reintentar no lo arreglaría.
		return 200, duplicate
	}
	list, _ := payload["attachments"].([]any)
	if slices.ContainsFunc(list, func(item any) bool {
		file, _ := item.(map[string]any)
		return file["type"] == "PDF"
	}) {
		return 200, duplicate
	}
	fileID, ok := c.upload(up.PDFName, up.PDF, permissions(userID))
	if !ok {
		return 502, failure{"No se pudieron guardar los archivos."}
	}
	payload["attachments"] = append(list, attachment{fileID, up.PDFName, "PDF"})
	if !c.savePayload(id, payload) {
		c.call("DELETE", filesPath+"/"+url.PathEscape(fileID), "", nil, nil)
		return 502, failure{"No se pudo actualizar tu factura."}
	}
	return 200, map[string]string{"id": id, "uuid": uuid, "status": "pdf_added"}
}

// setStatus marca una factura como cancelada en el SAT o la vuelve a dejar
// vigente. Guarda lo mismo que la casilla del detalle: cancelada {fecha}.
func (c client) setStatus(userID, uuid string, body []byte) (int, any) {
	if uuid == "" {
		return 422, failure{"Falta el parámetro uuid."}
	}
	var req struct {
		Estatus string  `json:"estatus"`
		Fecha   *string `json:"fecha"`
	}
	if json.Unmarshal(body, &req) != nil {
		return 422, failure{"Manda un JSON con estatus \"cancelada\" o \"vigente\"."}
	}
	estatus := strings.ToLower(strings.TrimSpace(req.Estatus))
	if estatus != "cancelada" && estatus != "vigente" {
		return 422, failure{"El estatus debe ser \"cancelada\" o \"vigente\"."}
	}
	fecha := now().In(mexico).Format("2006-01-02")
	if req.Fecha != nil && estatus == "cancelada" {
		fecha = strings.TrimSpace(*req.Fecha)
		if _, err := time.Parse("2006-01-02", fecha); err != nil || !isoDate.MatchString(fecha) {
			return 422, failure{"Revisa la fecha de cancelación: usa AAAA-MM-DD."}
		}
	}

	id := rowID(userID, uuid)
	var row struct {
		Payload string `json:"payload"`
	}
	switch c.call("GET", rowsPath+"/"+id, "", nil, &row) {
	case 200:
	case 404:
		return 404, map[string]string{"uuid": uuid, "status": "not_found"}
	default:
		return 502, failure{"No se pudo consultar tus facturas."}
	}
	payload, ok := readPayload(row.Payload)
	if !ok {
		return 502, failure{"No se pudo leer tu factura."}
	}
	previous, cancelled := payload["cancelada"].(map[string]any)
	result := map[string]string{"id": id, "uuid": uuid, "status": "unchanged"}
	if estatus == "cancelada" {
		// Sin fecha explícita se conserva la que ya estaba (por ejemplo, la de
		// los metadatos del SAT); un reintento de Muse no la cambia.
		if stored, ok := previous["fecha"].(string); cancelled && ok && isoDate.MatchString(stored) && req.Fecha == nil {
			fecha = stored
		}
		result["fecha"] = fecha
		if cancelled && previous["fecha"] == fecha {
			return 200, result
		}
		payload["cancelada"] = map[string]string{"fecha": fecha}
		result["status"] = "cancelled"
	} else {
		if _, has := payload["cancelada"]; !has {
			return 200, result
		}
		delete(payload, "cancelada")
		result["status"] = "restored"
	}
	if !c.savePayload(id, payload) {
		return 502, failure{"No se pudo actualizar tu factura."}
	}
	return 200, result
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

// apiClient arma el cliente de Appwrite con la clave dinámica de la ejecución.
func apiClient(ctx openruntimes.Context) client {
	return client{
		endpoint: strings.TrimRight(os.Getenv("APPWRITE_FUNCTION_API_ENDPOINT"), "/"),
		project:  os.Getenv("APPWRITE_FUNCTION_PROJECT_ID"),
		key:      ctx.Req.Headers["x-appwrite-key"],
		http:     &http.Client{Timeout: 20 * time.Second},
	}
}

// isAPIPath indica si la ruta pertenece a la API de Muse.
func isAPIPath(path string) bool {
	return path == "/api/v1/facturas" || path == "/api/v1/facturas/"
}

// isMovementPath indica si la ruta pertenece a la ingesta de movimientos.
func isMovementPath(path string) bool {
	return path == "/api/v1/movimientos" || path == "/api/v1/movimientos/"
}
