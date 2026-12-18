package handler

import (
	"bytes"
	"encoding/json"
	"mime"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	movementsPath  = "/tablesdb/miconta/tables/movimientos/rows"
	maxMovement    = 64 * 1024
	maxMovementTxt = 4000
	maxShort       = 500
	maxSource      = 200
)

// movement es el cuerpo que manda Message487 (y, después, Muse con correos).
type movement struct {
	SchemaVersion *json.Number `json:"schema_version"`
	EventID       string       `json:"event_id"`
	DeviceID      string       `json:"device_id"`
	DeviceCode    string       `json:"device_code"`
	MessageType   string       `json:"message_type"`
	ChannelID     string       `json:"channel_id"`
	OccurredAt    string       `json:"occurred_at"`
	Source        string       `json:"source"`
	SourceName    string       `json:"source_name"`
	Title         string       `json:"title"`
	Sender        string       `json:"sender"`
	Text          string       `json:"text"`
}

// event_id de 1 a 128 caracteres [A-Za-z0-9._:-], como pide el contrato.
var eventIDPattern = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,128}$`)

func movementID(userID, eventID string) string {
	return sha256hex(userID + "|mov|" + eventID)[:36]
}

func tooLong(max int, values ...string) bool {
	for _, v := range values {
		if utf8.RuneCountInString(v) > max {
			return true
		}
	}
	return false
}

// handleMovement recibe un aviso del celular (o un correo de Muse) y lo guarda
// como movimiento "nuevo". Un reintento con el mismo event_id da el mismo ACK.
func handleMovement(c client, method string, headers map[string]string, body []byte) (int, any) {
	if c.key == "" {
		return 500, failure{"La función no tiene una clave de Appwrite configurada."}
	}
	if method != "POST" {
		return 405, failure{"Método no permitido."}
	}
	userID, secret, ok := readToken(headers)
	if !ok {
		return 401, invalidToken
	}
	_, found, status, fail := c.verifyTokens(userID, secret)
	if status != 0 {
		return status, fail
	}
	if mt, _, err := mime.ParseMediaType(headers["content-type"]); err != nil || mt != "application/json" {
		return 415, failure{"El contenido debe ser application/json."}
	}
	if len(body) > maxMovement {
		return 413, failure{"El aviso supera los 64 KB."}
	}

	var m movement
	decoder := json.NewDecoder(bytes.NewReader(body))
	if decoder.Decode(&m) != nil {
		return 422, failure{"El cuerpo no es un JSON válido."}
	}
	if m.SchemaVersion == nil || m.SchemaVersion.String() != "1" {
		return 422, failure{"Solo se acepta schema_version 1."}
	}
	if !eventIDPattern.MatchString(m.EventID) {
		return 422, failure{"event_id debe tener de 1 a 128 caracteres: letras, números, punto, guion, guion bajo o dos puntos."}
	}
	switch m.MessageType {
	case "notification", "sms", "test", "email":
	default:
		return 422, failure{"El tipo de mensaje no es válido."}
	}
	// El token de Muse solo sirve para correos; el del teléfono, para todo lo demás.
	if !found.Notif && !(found.API && m.MessageType == "email") {
		return 401, invalidToken
	}
	ack := map[string]string{"status": "accepted", "event_id": m.EventID}
	if m.MessageType == "test" {
		return 200, ack
	}

	occurred, err := time.Parse(time.RFC3339, strings.TrimSpace(m.OccurredAt))
	if err != nil {
		return 422, failure{"occurred_at debe ser una fecha ISO 8601."}
	}
	if strings.TrimSpace(m.Source) == "" || tooLong(maxSource, m.Source) {
		return 422, failure{"Falta source o es demasiado largo."}
	}
	if tooLong(maxMovementTxt, m.Text) {
		return 422, failure{"El texto supera los 4000 caracteres."}
	}
	if tooLong(maxShort, m.DeviceID, m.DeviceCode, m.ChannelID, m.SourceName, m.Title, m.Sender) {
		return 422, failure{"Algún campo del aviso es demasiado largo."}
	}

	device := m.DeviceCode
	if device == "" {
		device = m.DeviceID
	}
	title := m.Title
	if title == "" {
		title = m.Sender
	}
	// "titulo" y "texto" van siempre, aunque estén vacíos (un aviso con el
	// contenido oculto llega sin texto); los demás vacíos se omiten.
	payload := map[string]string{"titulo": title, "texto": m.Text}
	for key, value := range map[string]string{
		"eventId": m.EventID, "tipoMensaje": m.MessageType, "recibido": m.OccurredAt,
		"fuente": m.Source, "fuenteNombre": m.SourceName, "canal": m.ChannelID,
		"dispositivo": device,
	} {
		if value != "" {
			payload[key] = value
		}
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return 502, failure{"No se pudo guardar el aviso."}
	}
	local := occurred.In(mexico)
	id := movementID(userID, m.EventID)
	row := map[string]any{
		"rowId": id,
		"data": map[string]any{
			"month":   local.Format("2006-01"),
			"fecha":   local.Format("2006-01-02"),
			"fuente":  m.Source,
			"estado":  "nuevo",
			"payload": string(raw),
		},
		"permissions": permissions(userID),
	}
	switch c.callJSON("POST", movementsPath, row, nil) {
	case 200, 201: // fila nueva: una sola push por aviso
		avisarPush(id)
		return 200, ack
	case 409: // reintento del mismo evento, ya estaba guardado
		return 200, ack
	}
	return 502, failure{"No se pudo guardar el aviso."}
}

// Sustituibles en pruebas. Main hace que pushLog escriba en el log de la ejecución.
var (
	pushTimeout = 3 * time.Second
	pushLog     = func(string) {}
)

// avisarPush le avisa a Vercel que llegó un aviso nuevo para que mande la
// notificación al celular. Sin MICONTA_PUSH_URL o MICONTA_PUSH_SECRET no hace
// nada. Cualquier falla solo se registra: el ACK nunca depende de la push. El
// log nunca lleva la URL, el secreto ni err.Error() (un url.Error trae la URL).
func avisarPush(rowID string) {
	url, secret := os.Getenv("MICONTA_PUSH_URL"), os.Getenv("MICONTA_PUSH_SECRET")
	if url == "" || secret == "" {
		return
	}
	raw, _ := json.Marshal(map[string]string{"id": rowID})
	req, err := http.NewRequest("POST", url, bytes.NewReader(raw))
	if err != nil {
		pushLog("push: sin respuesta")
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+secret)
	res, err := (&http.Client{Timeout: pushTimeout}).Do(req)
	if err != nil {
		pushLog("push: sin respuesta")
		return
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		pushLog("push: estado " + strconv.Itoa(res.StatusCode))
	}
}
