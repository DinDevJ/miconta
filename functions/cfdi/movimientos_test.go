package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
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

// pushFalsa es el servidor de Vercel que recibe el aviso de la función.
type pushFalsa struct {
	mu       sync.Mutex
	llamadas int
	cuerpo   string
	auth     string
	tipo     string
	espera   time.Duration
	estado   int
}

func (p *pushFalsa) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	raw, _ := io.ReadAll(r.Body)
	p.mu.Lock()
	p.llamadas++
	p.cuerpo = string(raw)
	p.auth = r.Header.Get("Authorization")
	p.tipo = r.Header.Get("Content-Type")
	espera, estado := p.espera, p.estado
	p.mu.Unlock()
	if espera > 0 {
		select {
		case <-time.After(espera):
		case <-r.Context().Done():
		}
	}
	if estado == 0 {
		estado = 202
	}
	w.WriteHeader(estado)
}

func (p *pushFalsa) total() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.llamadas
}

// conPush levanta la push falsa y configura las variables de la función.
func conPush(t *testing.T, p *pushFalsa) *httptest.Server {
	srv := httptest.NewServer(p)
	t.Cleanup(srv.Close)
	t.Setenv("MICONTA_PUSH_URL", srv.URL)
	t.Setenv("MICONTA_PUSH_SECRET", "s3")
	return srv
}

// capturaLog sustituye pushLog y lo restaura al terminar la prueba.
func capturaLog(t *testing.T) *[]string {
	var mensajes []string
	var mu sync.Mutex
	antes := pushLog
	pushLog = func(m string) {
		mu.Lock()
		mensajes = append(mensajes, m)
		mu.Unlock()
	}
	t.Cleanup(func() { pushLog = antes })
	return &mensajes
}

func TestPushSoloAlCrear(t *testing.T) {
	p := &pushFalsa{}
	conPush(t, p)
	_, c, done := newFake(t)
	defer done()
	var acks []map[string]any
	for i := 0; i < 3; i++ {
		status, out := postMov(t, c, phoneToken, movBody(t, nil))
		if status != 200 {
			t.Fatalf("intento %d: %d, %v", i, status, out)
		}
		acks = append(acks, out)
	}
	for i, ack := range acks {
		if len(ack) != 2 || ack["status"] != "accepted" || ack["event_id"] != "e1" {
			t.Fatalf("ACK %d distinto: %v", i, ack)
		}
	}
	if p.total() != 1 {
		t.Fatalf("llamadas a la push: %d", p.total())
	}
	want := `{"id":"` + movementID("u1", "e1") + `"}`
	if strings.TrimSpace(p.cuerpo) != want {
		t.Fatalf("cuerpo %q, se esperaba %q", p.cuerpo, want)
	}
	if p.auth != "Bearer s3" || p.tipo != "application/json" {
		t.Fatalf("Authorization %q, Content-Type %q", p.auth, p.tipo)
	}
}

func TestPushNoEnPruebaNiError(t *testing.T) {
	p := &pushFalsa{}
	conPush(t, p)
	f, c, done := newFake(t)
	defer done()
	status, out := postMov(t, c, phoneToken, movBody(t, map[string]any{"message_type": "test"}))
	if status != 200 || out["status"] != "accepted" || p.total() != 0 {
		t.Fatalf("test: %d, %v, llamadas %d", status, out, p.total())
	}
	f.movStatus = 500
	status, out = postMov(t, c, phoneToken, movBody(t, nil))
	if status != 502 || out["error"] == nil || p.total() != 0 {
		t.Fatalf("Appwrite caído: %d, %v, llamadas %d", status, out, p.total())
	}
}

func TestPushSinVariables(t *testing.T) {
	lenta := &pushFalsa{espera: 500 * time.Millisecond}
	srv := httptest.NewServer(lenta)
	defer srv.Close()
	for _, vars := range []map[string]string{
		{"MICONTA_PUSH_URL": "", "MICONTA_PUSH_SECRET": ""},
		{"MICONTA_PUSH_URL": srv.URL, "MICONTA_PUSH_SECRET": ""},
		{"MICONTA_PUSH_URL": "", "MICONTA_PUSH_SECRET": "s3"},
	} {
		for k, v := range vars {
			t.Setenv(k, v)
		}
		_, c, done := newFake(t)
		inicio := time.Now()
		status, out := postMov(t, c, phoneToken, movBody(t, nil))
		tardo := time.Since(inicio)
		done()
		if status != 200 || out["status"] != "accepted" || out["event_id"] != "e1" {
			t.Fatalf("%v: %d, %v", vars, status, out)
		}
		if tardo >= 100*time.Millisecond {
			t.Fatalf("%v: tardó %v", vars, tardo)
		}
	}
	if lenta.total() != 0 {
		t.Fatalf("llamadas a la push: %d", lenta.total())
	}
}

func TestPushLentaOFallidaNoCambiaElAck(t *testing.T) {
	antes := pushTimeout
	pushTimeout = 50 * time.Millisecond
	t.Cleanup(func() { pushTimeout = antes })
	for _, tc := range []struct {
		p    *pushFalsa
		want string
	}{
		{&pushFalsa{espera: 500 * time.Millisecond}, "push: sin respuesta"},
		{&pushFalsa{estado: 500}, "push: estado 500"},
	} {
		p := tc.p
		mensajes := capturaLog(t)
		srv := conPush(t, p)
		_, c, done := newFake(t)
		inicio := time.Now()
		status, out := postMov(t, c, phoneToken, movBody(t, nil))
		tardo := time.Since(inicio)
		done()
		if status != 200 || len(out) != 2 || out["status"] != "accepted" || out["event_id"] != "e1" {
			t.Fatalf("ACK: %d, %v", status, out)
		}
		if tardo >= 400*time.Millisecond {
			t.Fatalf("no respetó el timeout: %v", tardo)
		}
		if p.total() != 1 {
			t.Fatalf("llamadas a la push: %d", p.total())
		}
		if len(*mensajes) != 1 {
			t.Fatalf("log: %v", *mensajes)
		}
		m := (*mensajes)[0]
		if strings.Contains(m, "s3") || strings.Contains(m, srv.URL) || strings.Contains(m, "127.0.0.1") {
			t.Fatalf("el log filtra datos: %q", m)
		}
		if m != tc.want {
			t.Fatalf("mensaje %q, se esperaba %q", m, tc.want)
		}
	}
}
