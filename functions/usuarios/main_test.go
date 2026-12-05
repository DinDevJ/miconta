package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestOnlyActiveAdminCanCreate(t *testing.T) {
	for _, test := range []struct {
		name   string
		labels []string
		active bool
		want   int
	}{
		{"normal", []string{}, true, 403}, {"suspendido", []string{"admin"}, false, 403}, {"admin", []string{"admin"}, true, 201}} {
		t.Run(test.name, func(t *testing.T) {
			created := false
			svc := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/account":
					if r.Header.Get("X-Appwrite-JWT") != "session" || r.Header.Get("X-Appwrite-Key") != "" {
						t.Error("credenciales de sesión incorrectas")
					}
					json.NewEncoder(w).Encode(map[string]any{"labels": test.labels, "status": test.active})
				case "/users":
					if r.Method != "POST" || r.Header.Get("X-Appwrite-Key") != "server" {
						t.Error("credenciales del servidor incorrectas")
					}
					var v map[string]string
					json.NewDecoder(r.Body).Decode(&v)
					if len(v) != 3 || v["email"] != "ejemplo@example.com" || v["userId"] != "unique()" {
						t.Error("alta inesperada")
					}
					created = true
					w.WriteHeader(201)
					w.Write([]byte(`{"$id":"created"}`))
				default:
					t.Fatal("ruta inesperada")
				}
			}))
			defer svc.Close()
			c := client{svc.URL, "project", "server", "session", svc.Client()}
			got, _ := handle(c, []byte(`{"action":"create","name":"Ejemplo","email":"ejemplo@example.com"}`))
			if got != test.want || created != (got == 201) {
				t.Fatalf("status %d, alta %v", got, created)
			}
		})
	}
}
