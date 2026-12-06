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

func TestTaxTotals(t *testing.T) {
	const concept = `<c:Impuestos><c:Traslados><c:Traslado Impuesto="002" TipoFactor="Tasa" Importe="16.001234"/></c:Traslados></c:Impuestos>`
	withLine := strings.Replace(sample, `ClaveProdServ="01010101"/>`, `ClaveProdServ="01010101">`+concept+`</c:Concepto>`, 1)
	const summary = `<c:Impuestos><c:Traslados><c:Traslado Impuesto="002" Importe="16.00"/><c:Traslado Impuesto="002" Importe="8.05"/><c:Traslado Impuesto="003" Importe="88"/><c:Traslado Impuesto="002" TipoFactor="Exento"/></c:Traslados><c:Retenciones><c:Retencion Impuesto="001" Importe="1.25"/><c:Retencion Impuesto="002" Importe="2.00"/></c:Retenciones></c:Impuestos>`
	for _, tc := range []struct{ body, vat, withheld, isr string }{{sample, "0.000000", "0.000000", "0.000000"}, {withLine, "16.001234", "0.000000", "0.000000"}, {strings.Replace(withLine, "<c:Complemento>", summary+"<c:Complemento>", 1), "24.050000", "2.000000", "1.250000"}} {
		d, err := parse([]byte(tc.body))
		if err != nil || d.VAT != tc.vat || d.VATWithheld != tc.withheld || d.ISR != tc.isr {
			t.Fatalf("IVA %s IVA retenido %s ISR %s error %v", d.VAT, d.VATWithheld, d.ISR, err)
		}
	}
}

func TestPaymentMethodAndRate(t *testing.T) {
	withBoth := strings.Replace(sample, `Moneda="MXN"`, `Moneda="USD" MetodoPago="PPD" TipoCambio="17.250000"`, 1)
	got, err := parse([]byte(withBoth))
	if err != nil || got.PaymentMethod != "PPD" || got.ExchangeRate != "17.250000" {
		t.Fatalf("método %q, tipo de cambio %q, error %v", got.PaymentMethod, got.ExchangeRate, err)
	}
	got, err = parse([]byte(sample))
	if err != nil || got.PaymentMethod != "" || got.ExchangeRate != "" {
		t.Fatalf("sin atributos: método %q, tipo de cambio %q, error %v", got.PaymentMethod, got.ExchangeRate, err)
	}
	if _, err = parse([]byte(strings.Replace(sample, `Moneda="MXN"`, `Moneda="MXN" MetodoPago="XYZ"`, 1))); err == nil || err.Error() != "Método de pago no reconocido." {
		t.Fatalf("método inválido: %v", err)
	}
	if _, err = parse([]byte(strings.Replace(sample, `Moneda="MXN"`, `Moneda="MXN" TipoCambio="abc"`, 1))); err == nil || err.Error() != "El tipo de cambio no es válido." {
		t.Fatalf("tipo de cambio inválido: %v", err)
	}
}
