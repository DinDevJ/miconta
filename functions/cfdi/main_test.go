package handler

import (
	"strings"
	"testing"
)

const sample = `<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" Fecha="2026-01-31T23:59:59" Total="123.450000" Moneda="MXN" TipoDeComprobante="I"><c:Emisor Rfc="AAA010101AAA"/><c:Receptor Nombre="Público en general" Rfc="XAXX010101000"/><c:Conceptos><c:Concepto Descripcion="Servicio de prueba" Cantidad="1" ClaveProdServ="01010101"/></c:Conceptos><c:Complemento><t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"/></c:Complemento></c:Comprobante>`

func TestReadInvoice(t *testing.T) {
	for _, body := range []string{sample, strings.NewReplacer("cfd/4", "cfd/3", "4.0", "3.3").Replace(sample)} {
		invoice, err := parse([]byte(body))
		if err != nil || invoice.Date != "2026-01-31" || invoice.Total != "123.450000" || len(invoice.Lines) != 1 || invoice.UUID != "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA" {
			t.Fatalf("%+v %v", invoice, err)
		}
	}
}
func TestRejectInvalid(t *testing.T) {
	for _, body := range []string{sample + "<otra/>", strings.Replace(sample, "4.0", "1.0", 1), strings.Replace(sample, "123.450000", "-1", 1), strings.Replace(sample, "T23:59:59", "", 1), strings.Repeat("x", 1048577)} {
		if _, err := parse([]byte(body)); err == nil {
			t.Fatal("aceptó entrada inválida")
		}
	}
}
