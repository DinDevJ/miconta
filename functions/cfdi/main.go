package handler

import (
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"regexp"
	"strings"
	"time"

	"github.com/open-runtimes/types-for-go/v4/openruntimes"
)

type Party struct {
	Name string `xml:"Nombre,attr" json:"name"`
	RFC  string `xml:"Rfc,attr" json:"rfc"`
}
type Line struct {
	Description string `xml:"Descripcion,attr" json:"description"`
	Code        string `xml:"ClaveProdServ,attr" json:"code"`
	Quantity    string `xml:"Cantidad,attr" json:"quantity"`
}
type Invoice struct {
	UUID     string `json:"uuid"`
	Date     string `json:"issued"`
	Currency string `json:"currency"`
	Total    string `json:"total"`
	Type     string `json:"cfdiType"`
	Issuer   Party  `json:"issuer"`
	Receiver Party  `json:"receiver"`
	Lines    []Line `json:"lines"`
}
type document struct {
	XMLName    xml.Name `xml:"Comprobante"`
	Version    string   `xml:"Version,attr"`
	Date       string   `xml:"Fecha,attr"`
	Total      string   `xml:"Total,attr"`
	Currency   string   `xml:"Moneda,attr"`
	Type       string   `xml:"TipoDeComprobante,attr"`
	Issuer     Party    `xml:"Emisor"`
	Receiver   Party    `xml:"Receptor"`
	Lines      []Line   `xml:"Conceptos>Concepto"`
	Complement struct {
		Stamp struct {
			UUID string `xml:"UUID,attr"`
		} `xml:"http://www.sat.gob.mx/TimbreFiscalDigital TimbreFiscalDigital"`
	} `xml:"Complemento"`
}

var (
	amount   = regexp.MustCompile(`^[0-9]{1,18}(\.[0-9]{1,6})?$`)
	currency = regexp.MustCompile(`^[A-Z]{3}$`)
	uuid     = regexp.MustCompile(`^[[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12}$`)
)

func parse(body []byte) (Invoice, error) {
	var doc document
	var empty Invoice
	if len(body) > 1024*1024 {
		return empty, errors.New("El XML supera 1 MB.")
	}
	decoder := xml.NewDecoder(bytes.NewReader(bytes.TrimPrefix(body, []byte{0xef, 0xbb, 0xbf})))
	if err := decoder.Decode(&doc); err != nil {
		return empty, errors.New("No se pudo leer el XML del comprobante.")
	}
	for {
		t, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if _, ok := t.(xml.Comment); ok && err == nil {
			continue
		}
		if data, ok := t.(xml.CharData); ok && len(bytes.TrimSpace(data)) == 0 && err == nil {
			continue
		}
		return empty, errors.New("El archivo contiene datos después del comprobante.")
	}
	namespaces := map[string]string{"3.3": "http://www.sat.gob.mx/cfd/3", "4.0": "http://www.sat.gob.mx/cfd/4"}
	namespace, supported := namespaces[doc.Version]
	if !supported || doc.XMLName.Space != namespace {
		return empty, errors.New("Se requiere un CFDI 3.3 o 4.0.")
	}
	if doc.Type != "I" && doc.Type != "E" {
		return empty, errors.New("El libro admite facturas de ingreso y notas de crédito. Este CFDI es de otro tipo.")
	}
	date, err := time.Parse("2006-01-02T15:04:05", doc.Date)
	if err != nil || !amount.MatchString(doc.Total) || !currency.MatchString(doc.Currency) || !uuid.MatchString(doc.Complement.Stamp.UUID) || doc.Issuer.RFC == "" || doc.Receiver.RFC == "" || len(doc.Lines) == 0 {
		return empty, errors.New("Revisa que el CFDI tenga fecha, total, moneda, RFC, conceptos y UUID de timbrado.")
	}
	return Invoice{UUID: strings.ToUpper(doc.Complement.Stamp.UUID), Date: date.Format("2006-01-02"), Currency: doc.Currency, Total: doc.Total, Type: doc.Type, Issuer: doc.Issuer, Receiver: doc.Receiver, Lines: doc.Lines}, nil
}

func Main(ctx openruntimes.Context) openruntimes.Response {
	result, err := parse(ctx.Req.BodyBinary())
	if err != nil {
		return ctx.Res.Json(map[string]string{"error": err.Error()}, ctx.Res.WithStatusCode(422))
	}
	return ctx.Res.Json(result)
}
