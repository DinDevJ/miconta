package handler

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/open-runtimes/types-for-go/v4/openruntimes"
)

type client struct {
	endpoint, project, key, jwt string
	http                        *http.Client
}

type request struct {
	Action string `json:"action"`
	Name   string `json:"name"`
	Email  string `json:"email"`
	Cursor string `json:"cursor"`
}
type member struct {
	ID    string `json:"$id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}
type failure struct {
	Error string `json:"error"`
}

func (c client) call(method, path string, input, output any, session bool) int {
	var body bytes.Buffer
	if input != nil {
		if err := json.NewEncoder(&body).Encode(input); err != nil {
			return 500
		}
	}
	req, err := http.NewRequest(method, c.endpoint+path, &body)
	if err != nil {
		return 500
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Appwrite-Project", c.project)
	if session {
		req.Header.Set("X-Appwrite-JWT", c.jwt)
	} else {
		req.Header.Set("X-Appwrite-Key", c.key)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return 502
	}
	defer res.Body.Close()
	if res.StatusCode >= 200 && res.StatusCode < 300 && output != nil {
		if err := json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(output); err != nil {
			return 502
		}
	}
	return res.StatusCode
}

func handle(c client, body []byte) (int, any) {
	if c.jwt == "" || c.key == "" {
		return 403, failure{"Esta operación requiere una sesión de administrador."}
	}
	var account struct {
		Labels []string `json:"labels"`
		Status bool     `json:"status"`
	}
	status := c.call("GET", "/account", nil, &account, true)
	if status >= 500 {
		return 502, failure{"No se pudo verificar tu sesión."}
	}
	if status != 200 || !account.Status || !slices.Contains(account.Labels, "admin") {
		return 403, failure{"Acceso exclusivo para el administrador."}
	}
	var in request
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if len(body) > 4096 || decoder.Decode(&in) != nil {
		return 400, failure{"Solicitud inválida."}
	}
	switch in.Action {
	case "list":
		params := url.Values{}
		params.Add("queries[]", `{"method":"limit","values":[25]}`)
		if in.Cursor != "" {
			query, _ := json.Marshal(map[string]any{"method": "cursorAfter", "values": []string{in.Cursor}})
			params.Add("queries[]", string(query))
		}
		var page struct {
			Users []member `json:"users"`
			Total int      `json:"total"`
		}
		if c.call("GET", "/users?"+params.Encode(), nil, &page, false) != 200 {
			return 502, failure{"No se pudo cargar la lista de usuarios."}
		}
		return 200, page
	case "create":
		email, name := strings.TrimSpace(in.Email), strings.TrimSpace(in.Name)
		address, err := mail.ParseAddress(email)
		if err != nil || address.Address != email || len(email) > 254 || name == "" || utf8.RuneCountInString(name) > 128 {
			return 400, failure{"Revisa el nombre y el correo."}
		}
		var created member
		status = c.call("POST", "/users", map[string]string{"userId": "unique()", "name": name, "email": email}, &created, false)
		if status == 409 {
			return 409, failure{"Ya existe una cuenta con ese correo."}
		}
		if status == 400 {
			return 400, failure{"Appwrite rechazó los datos de la cuenta."}
		}
		if status != 201 {
			return 502, failure{"No se pudo confirmar el alta. Revisa la lista antes de reintentar."}
		}
		return 201, created
	default:
		return 400, failure{"Acción desconocida."}
	}
}

func Main(ctx openruntimes.Context) openruntimes.Response {
	c := client{endpoint: strings.TrimRight(os.Getenv("APPWRITE_FUNCTION_API_ENDPOINT"), "/"), project: os.Getenv("APPWRITE_FUNCTION_PROJECT_ID"),
		key: ctx.Req.Headers["x-appwrite-key"], jwt: ctx.Req.Headers["x-appwrite-user-jwt"], http: &http.Client{Timeout: 6 * time.Second}}
	status, body := handle(c, ctx.Req.BodyBinary())
	return ctx.Res.Json(body, ctx.Res.WithStatusCode(status))
}
