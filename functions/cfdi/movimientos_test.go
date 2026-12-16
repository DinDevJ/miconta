package handler

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

var phoneToken = map[string]string{"authorization": "Bearer mc_u1_tel_1", "content-type": "application/json"}

func movBody(t *testing.T, over map[string]any) []byte {
	m := map[string]any{
		"schema_version": 1,
		"event_id":       "e1",
		"device_id":      "dev-uuid",
		"device_code":    "pixel",
		"message_type":   "notification",
		"channel_id":     "alertas",
		"occurred_at":    "2026-12-01T18:30:00Z",
		"source":         "mx.bank.app",
		"source_name":    "Banco",
		"title":          "Compra",
		"text":           "Compra por $1,234.56 en TIENDA",
	}
	for k, v := range over {
		if v == nil {
			delete(m, k)
		} else {
			m[k] = v
		}
	}
	raw, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func postMov(t *testing.T, c client, headers map[string]string, body []byte) (int, map[string]any) {
	status, out := handleMovement(c, "POST", headers, body)
	return status, toMap(t, out)
}

func TestMovimientoGuardaUnaVez(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	for i := 0; i < 3; i++ {
		status, out := postMov(t, c, phoneToken, movBody(t, nil))
		if status != 200 || out["status"] != "accepted" || out["event_id"] != "e1" {
			t.Fatalf("intento %d: %d, %v", i, status, out)
		}
	}
	if len(f.movRows) != 1 || f.movPosts != 3 {
		t.Fatalf("filas %d, intentos %d", len(f.movRows), f.movPosts)
	}
	id := hexHash("u1|mov|e1")[:36]
	row, ok := f.movRows[id]
	if !ok {
		t.Fatalf("falta la fila %s: %v", id, f.movRows)
	}
	data := row["data"].(map[string]any)
	if data["estado"] != "nuevo" || data["fuente"] != "mx.bank.app" || data["fecha"] != "2026-12-01" || data["month"] != "2026-12" {
		t.Fatalf("data: %v", data)
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(data["payload"].(string)), &payload); err != nil {
		t.Fatal(err)
	}
	want := map[string]any{"eventId": "e1", "tipoMensaje": "notification", "recibido": "2026-12-01T18:30:00Z",
		"fuente": "mx.bank.app", "fuenteNombre": "Banco", "canal": "alertas", "dispositivo": "pixel",
		"titulo": "Compra", "texto": "Compra por $1,234.56 en TIENDA"}
	if len(payload) != len(want) {
		t.Fatalf("payload: %v", payload)
	}
	for k, v := range want {
		if payload[k] != v {
			t.Fatalf("payload[%s] = %v, se esperaba %v", k, payload[k], v)
		}
	}
}

func TestMovimientoOmiteVaciosYUsaRespaldos(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	body := movBody(t, map[string]any{"device_code": "", "title": "", "sender": "BANCO", "channel_id": nil, "source_name": nil})
	if status, _ := postMov(t, c, phoneToken, body); status != 200 {
		t.Fatalf("status %d", status)
	}
	var payload map[string]any
	for _, row := range f.movRows {
		json.Unmarshal([]byte(row["data"].(map[string]any)["payload"].(string)), &payload)
	}
	if payload["dispositivo"] != "dev-uuid" || payload["titulo"] != "BANCO" {
		t.Fatalf("payload: %v", payload)
	}
	if _, ok := payload["canal"]; ok {
		t.Fatalf("canal vacío debe omitirse: %v", payload)
	}
	if _, ok := payload["fuenteNombre"]; ok {
		t.Fatalf("fuenteNombre vacío debe omitirse: %v", payload)
	}
}

// Un aviso con el contenido oculto puede llegar sin texto: se guarda igual y
// el payload lleva "texto" (y "titulo") vacíos para que el lector no truene.
func TestMovimientoTextoVacioSeGuardaConTexto(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	body := movBody(t, map[string]any{"text": "", "title": "", "sender": nil})
	if status, out := postMov(t, c, phoneToken, body); status != 200 {
		t.Fatalf("status %d, %v", status, out)
	}
	if len(f.movRows) != 1 {
		t.Fatalf("filas: %d", len(f.movRows))
	}
	var payload map[string]any
	for _, row := range f.movRows {
		json.Unmarshal([]byte(row["data"].(map[string]any)["payload"].(string)), &payload)
	}
	if texto, ok := payload["texto"]; !ok || texto != "" {
		t.Fatalf("falta texto vacío: %v", payload)
	}
	if titulo, ok := payload["titulo"]; !ok || titulo != "" {
		t.Fatalf("falta titulo vacío: %v", payload)
	}
}

func TestMovimientoFechaMexico(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	body := movBody(t, map[string]any{"occurred_at": "2026-12-01T03:00:00Z"})
	if status, _ := postMov(t, c, phoneToken, body); status != 200 {
		t.Fatalf("status %d", status)
	}
	for _, row := range f.movRows {
		data := row["data"].(map[string]any)
		if data["fecha"] != "2026-11-30" || data["month"] != "2026-11" {
			t.Fatalf("data: %v", data)
		}
	}
}

func TestMovimientoTestNoGuarda(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	body := movBody(t, map[string]any{"message_type": "test"})
	status, out := postMov(t, c, phoneToken, body)
	if status != 200 || out["status"] != "accepted" || out["event_id"] != "e1" || f.movPosts != 0 {
		t.Fatalf("status %d, %v, intentos %d", status, out, f.movPosts)
	}
}

func TestMovimientoValida(t *testing.T) {
	_, c, done := newFake(t)
	defer done()
	cases := []struct {
		name    string
		headers map[string]string
		body    []byte
		want    int
	}{
		{"sin event_id", phoneToken, movBody(t, map[string]any{"event_id": nil}), 422},
		{"event_id de 128", phoneToken, movBody(t, map[string]any{"event_id": strings.Repeat("a", 128)}), 200},
		{"event_id de 129", phoneToken, movBody(t, map[string]any{"event_id": strings.Repeat("a", 129)}), 422},
		{"event_id con símbolos válidos", phoneToken, movBody(t, map[string]any{"event_id": "A-z.0_9:x"}), 200},
		{"event_id con espacio", phoneToken, movBody(t, map[string]any{"event_id": "e 1"}), 422},
		{"event_id con espacio al final", phoneToken, movBody(t, map[string]any{"event_id": "e1 "}), 422},
		{"event_id con diagonal", phoneToken, movBody(t, map[string]any{"event_id": "e/1"}), 422},
		{"event_id con acento", phoneToken, movBody(t, map[string]any{"event_id": "evénto"}), 422},
		{"event_id con emoji", phoneToken, movBody(t, map[string]any{"event_id": "e😀"}), 422},
		{"event_id con salto de línea", phoneToken, movBody(t, map[string]any{"event_id": "e\n1"}), 422},
		{"texto de 4001", phoneToken, movBody(t, map[string]any{"text": strings.Repeat("a", 4001)}), 422},
		{"texto de 4000", phoneToken, movBody(t, map[string]any{"text": strings.Repeat("a", 4000)}), 200},
		{"schema 2", phoneToken, movBody(t, map[string]any{"schema_version": 2}), 422},
		{"sin schema", phoneToken, movBody(t, map[string]any{"schema_version": nil}), 422},
		{"tipo desconocido", phoneToken, movBody(t, map[string]any{"message_type": "otro"}), 422},
		{"fecha inválida", phoneToken, movBody(t, map[string]any{"occurred_at": "ayer"}), 422},
		{"sin fuente", phoneToken, movBody(t, map[string]any{"source": nil}), 422},
		{"json roto", phoneToken, []byte(`{`), 422},
		{"65 KB", phoneToken, movBody(t, map[string]any{"text": strings.Repeat("a", 65*1024)}), 413},
		{"text/plain", map[string]string{"authorization": phoneToken["authorization"], "content-type": "text/plain"}, movBody(t, nil), 415},
	}
	for _, tc := range cases {
		status, out := postMov(t, c, tc.headers, tc.body)
		if status != tc.want {
			t.Errorf("%s: %d, %v; se esperaba %d", tc.name, status, out, tc.want)
		}
		if status >= 400 && out["error"] == nil {
			t.Errorf("%s: falta el mensaje de error", tc.name)
		}
	}
}

func TestMovimientoMetodo(t *testing.T) {
	_, c, done := newFake(t)
	defer done()
	if status, _ := handleMovement(c, "GET", phoneToken, nil); status != 405 {
		t.Fatalf("status %d", status)
	}
}

func TestMovimientoToken(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	muse := map[string]string{"authorization": "Bearer mc_u1_secreto_1", "content-type": "application/json"}
	if status, _ := postMov(t, c, phoneToken, movBody(t, nil)); status != 200 {
		t.Fatalf("teléfono: %d", status)
	}
	if status, _ := postMov(t, c, muse, movBody(t, map[string]any{"event_id": "e2"})); status != 401 {
		t.Fatalf("Muse con notification: %d", status)
	}
	if status, _ := postMov(t, c, muse, movBody(t, map[string]any{"event_id": "e3", "message_type": "test"})); status != 401 {
		t.Fatalf("Muse con test: %d", status)
	}
	if status, _ := postMov(t, c, muse, movBody(t, map[string]any{"event_id": "e4", "message_type": "email"})); status != 200 {
		t.Fatalf("Muse con email: %d", status)
	}
	other := map[string]string{"authorization": "Bearer mc_u1_otro", "content-type": "application/json"}
	if status, _ := postMov(t, c, other, movBody(t, nil)); status != 401 {
		t.Fatalf("token ajeno: %d", status)
	}
	if status, _ := postMov(t, c, map[string]string{"content-type": "application/json"}, movBody(t, nil)); status != 401 {
		t.Fatalf("sin token: %d", status)
	}
	if len(f.movRows) != 2 {
		t.Fatalf("filas: %d", len(f.movRows))
	}
	// El token del teléfono no sirve en /api/v1/facturas.
	ct, body := uploadBody(t, nil, false)
	status, out := handle(c, "POST", map[string]string{"authorization": phoneToken["authorization"], "content-type": ct}, nil, body)
	if status != 401 || toMap(t, out)["error"] != "Token inválido." || f.created != nil {
		t.Fatalf("facturas con token del teléfono: %d, %v", status, out)
	}
}

func TestMovimientoPermisos(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	if status, _ := postMov(t, c, phoneToken, movBody(t, nil)); status != 200 {
		t.Fatalf("status %d", status)
	}
	for _, row := range f.movRows {
		var perms []string
		for _, p := range row["permissions"].([]any) {
			perms = append(perms, p.(string))
		}
		if !slices.Equal(perms, ownPerms("u1")) {
			t.Fatalf("permisos: %v", perms)
		}
	}
}

func TestMovimientoAppwriteCaido(t *testing.T) {
	f, c, done := newFake(t)
	defer done()
	f.movStatus = 500
	status, out := postMov(t, c, phoneToken, movBody(t, nil))
	if status != 502 || out["error"] == nil {
		t.Fatalf("status %d, %v", status, out)
	}
}

func TestMovimientoSinClave(t *testing.T) {
	_, c, done := newFake(t)
	defer done()
	c.key = ""
	if status, _ := postMov(t, c, phoneToken, movBody(t, nil)); status != 500 {
		t.Fatalf("status %d", status)
	}
}
