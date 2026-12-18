package handler

import (
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"math/big"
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
	Taxes       taxes  `xml:"Impuestos" json:"-"`
	Description string `xml:"Descripcion,attr" json:"description"`
	Code        string `xml:"ClaveProdServ,attr" json:"code"`
	Quantity    string `xml:"Cantidad,attr" json:"quantity"`
}
type tax struct {
	Code   string `xml:"Impuesto,attr"`
	Factor string `xml:"TipoFactor,attr"`
	Amount string `xml:"Importe,attr"`
}
type taxes struct {
	Transfers []tax `xml:"Traslados>Traslado"`
	Withheld  []tax `xml:"Retenciones>Retencion"`
}

func sumTax(items []tax, code string) (string, error) {
	total := new(big.Rat)
	for _, item := range items {
		if item.Code != code || item.Factor == "Exento" {
			continue
		}
		if !amount.MatchString(item.Amount) {
			return "", errors.New("El desglose de impuestos contiene un importe inválido.")
		}
		value, _ := new(big.Rat).SetString(item.Amount)
		total.Add(total, value)
	}
	return total.FloatString(6), nil
}

type Invoice struct {
	VAT         string `json:"vat"`
	VATWithheld string `json:"vatWithheld"`
	ISR         string `json:"isr"`
	UUID        string `json:"uuid"`
	Date        string `json:"issued"`
	Currency    string `json:"currency"`
	Total       string `json:"total"`
	Type        string `json:"cfdiType"`
	Issuer      Party  `json:"issuer"`
	Receiver    Party  `json:"receiver"`
	Lines       []Line `json:"lines"`

	PaymentMethod string    `json:"paymentMethod"`
	ExchangeRate  string    `json:"exchangeRate"`
	FormaPago     string    `json:"formaPago,omitempty"`
	Payments      []Payment `json:"payments,omitempty"`
}

// Payment es un Pago de un complemento tipo P con los documentos que liquida.
type Payment struct {
	Date string    `json:"date"`
	Docs []PaidDoc `json:"docs"`
}

// PaidDoc es un DoctoRelacionado. Partial indica saldo insoluto o parcialidad > 1.
type PaidDoc struct {
	UUID    string `json:"uuid"`
	Partial bool   `json:"partial"`
}

// payments es el nodo Pagos del complemento de pago 1.0 o 2.0.
type payments struct {
	Items []struct {
		Date string `xml:"FechaPago,attr"`
		Docs []struct {
			UUID    string `xml:"IdDocumento,attr"`
			Number  string `xml:"NumParcialidad,attr"`
			Balance string `xml:"ImpSaldoInsoluto,attr"`
		} `xml:"DoctoRelacionado"`
	} `xml:"Pago"`
}

type document struct {
	Taxes         taxes    `xml:"Impuestos"`
	XMLName       xml.Name `xml:"Comprobante"`
	Version       string   `xml:"Version,attr"`
	Date          string   `xml:"Fecha,attr"`
	Total         string   `xml:"Total,attr"`
	Currency      string   `xml:"Moneda,attr"`
	Type          string   `xml:"TipoDeComprobante,attr"`
	PaymentMethod string   `xml:"MetodoPago,attr"`
	ExchangeRate  string   `xml:"TipoCambio,attr"`
	FormaPago     string   `xml:"FormaPago,attr"`
	Issuer        Party    `xml:"Emisor"`
	Receiver      Party    `xml:"Receptor"`
	Lines         []Line   `xml:"Conceptos>Concepto"`
	Complement    struct {
		Stamp struct {
			UUID string `xml:"UUID,attr"`
		} `xml:"http://www.sat.gob.mx/TimbreFiscalDigital TimbreFiscalDigital"`
		Payments10 payments `xml:"http://www.sat.gob.mx/Pagos Pagos"`
		Payments20 payments `xml:"http://www.sat.gob.mx/Pagos20 Pagos"`
	} `xml:"Complemento"`
}

var (
	amount   = regexp.MustCompile(`^[0-9]{1,18}(\.[0-9]{1,6})?$`)
	currency = regexp.MustCompile(`^[A-Z]{3}$`)
	uuid     = regexp.MustCompile(`^[[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12}$`)
	counter  = regexp.MustCompile(`^[0-9]{1,9}$`)
)

// readPayments convierte los Pagos del complemento. Exige al menos un pago, y
// cada pago con fecha válida y al menos un documento con UUID válido.
func readPayments(doc document) ([]Payment, error) {
	items := append(doc.Complement.Payments10.Items, doc.Complement.Payments20.Items...)
	if len(items) == 0 {
		return nil, errors.New("El complemento de pago no tiene pagos.")
	}
	var result []Payment
	for _, item := range items {
		date, err := time.Parse("2006-01-02T15:04:05", item.Date)
		if err != nil {
			return nil, errors.New("Revisa la fecha de cada pago del complemento.")
		}
		if len(item.Docs) == 0 {
			return nil, errors.New("Cada pago del complemento debe tener al menos un documento relacionado.")
		}
		payment := Payment{Date: date.Format("2006-01-02")}
		for _, d := range item.Docs {
			if !uuid.MatchString(d.UUID) {
				return nil, errors.New("Un documento relacionado del complemento no tiene un UUID válido.")
			}
			if (d.Number != "" && !counter.MatchString(d.Number)) || (d.Balance != "" && !amount.MatchString(d.Balance)) {
				return nil, errors.New("Un documento relacionado del complemento tiene parcialidad o saldo inválidos.")
			}
			partial := false
			if d.Number != "" {
				number, _ := new(big.Int).SetString(d.Number, 10)
				partial = number.Cmp(big.NewInt(1)) > 0
			}
			if d.Balance != "" {
				balance, _ := new(big.Rat).SetString(d.Balance)
				partial = partial || balance.Sign() > 0
			}
			payment.Docs = append(payment.Docs, PaidDoc{UUID: strings.ToUpper(d.UUID), Partial: partial})
		}
		result = append(result, payment)
	}
	return result, nil
}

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
	if doc.Type != "I" && doc.Type != "E" && doc.Type != "P" {
		return empty, errors.New("El libro admite facturas de ingreso, notas de crédito y complementos de pago. Este CFDI es de otro tipo.")
	}
	date, err := time.Parse("2006-01-02T15:04:05", doc.Date)
	if doc.Type == "P" {
		if err != nil || !uuid.MatchString(doc.Complement.Stamp.UUID) || doc.Issuer.RFC == "" || doc.Receiver.RFC == "" || !amount.MatchString(doc.Total) || !currency.MatchString(doc.Currency) {
			return empty, errors.New("Revisa que el complemento de pago tenga fecha, RFC y UUID de timbrado.")
		}
		paid, err := readPayments(doc)
		if err != nil {
			return empty, err
		}
		return Invoice{VAT: "0.000000", VATWithheld: "0.000000", ISR: "0.000000", UUID: strings.ToUpper(doc.Complement.Stamp.UUID), Date: date.Format("2006-01-02"), Currency: doc.Currency, Total: doc.Total, Type: doc.Type, Issuer: doc.Issuer, Receiver: doc.Receiver, Lines: doc.Lines, FormaPago: doc.FormaPago, Payments: paid}, nil
	}
	if err != nil || !amount.MatchString(doc.Total) || !currency.MatchString(doc.Currency) || !uuid.MatchString(doc.Complement.Stamp.UUID) || doc.Issuer.RFC == "" || doc.Receiver.RFC == "" || len(doc.Lines) == 0 {
		return empty, errors.New("Revisa que el CFDI tenga fecha, total, moneda, RFC, conceptos y UUID de timbrado.")
	}
	if doc.PaymentMethod != "" && doc.PaymentMethod != "PUE" && doc.PaymentMethod != "PPD" {
		return empty, errors.New("Método de pago no reconocido.")
	}
	if doc.ExchangeRate != "" && !amount.MatchString(doc.ExchangeRate) {
		return empty, errors.New("El tipo de cambio no es válido.")
	}
	// Global totals already contain the concepts. Only fall back when a group is absent.
	transfers, withheld := doc.Taxes.Transfers, doc.Taxes.Withheld
	if len(transfers) == 0 {
		for _, l := range doc.Lines {
			transfers = append(transfers, l.Taxes.Transfers...)
		}
	}
	if len(withheld) == 0 {
		for _, l := range doc.Lines {
			withheld = append(withheld, l.Taxes.Withheld...)
		}
	}
	vat, err := sumTax(transfers, "002")
	if err != nil {
		return empty, err
	}
	vatWithheld, err := sumTax(withheld, "002")
	if err != nil {
		return empty, err
	}
	isr, err := sumTax(withheld, "001")
	if err != nil {
		return empty, err
	}
	return Invoice{VAT: vat, VATWithheld: vatWithheld, ISR: isr, UUID: strings.ToUpper(doc.Complement.Stamp.UUID), Date: date.Format("2006-01-02"), Currency: doc.Currency, Total: doc.Total, Type: doc.Type, Issuer: doc.Issuer, Receiver: doc.Receiver, Lines: doc.Lines, PaymentMethod: doc.PaymentMethod, ExchangeRate: doc.ExchangeRate, FormaPago: doc.FormaPago}, nil
}

func Main(ctx openruntimes.Context) openruntimes.Response {
	pushLog = func(m string) { ctx.Error(m) }
	if isMovementPath(ctx.Req.Path) {
		status, body := handleMovement(apiClient(ctx), strings.ToUpper(ctx.Req.Method), ctx.Req.Headers, ctx.Req.BodyBinary())
		return ctx.Res.Json(body, ctx.Res.WithStatusCode(status))
	}
	if isAPIPath(ctx.Req.Path) {
		status, body := handle(apiClient(ctx), strings.ToUpper(ctx.Req.Method), ctx.Req.Headers, ctx.Req.Query, ctx.Req.BodyBinary())
		return ctx.Res.Json(body, ctx.Res.WithStatusCode(status))
	}
	result, err := parse(ctx.Req.BodyBinary())
	if err != nil {
		return ctx.Res.Json(map[string]string{"error": err.Error()}, ctx.Res.WithStatusCode(422))
	}
	return ctx.Res.Json(result)
}
