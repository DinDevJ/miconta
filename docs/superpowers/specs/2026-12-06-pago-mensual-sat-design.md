# Pago mensual al SAT (IVA + ISR RESICO)

Fecha: 2026-12-06. Estado: aprobado por el usuario ("Lo apruebo así").

## Intención

Que miconta diga cuánto se paga al SAT en el mes: IVA a pagar más ISR a pagar (RESICO, régimen 626), listo para capturar en la declaración. Cuando se sube el acuse del mes, ese mes queda **congelado** con lo declarado (cifras redondeadas a pesos), y lo calculado solo sirve para avisar diferencias.

Evidencia del usuario (noviembre 2026): una venta de $15,010.40 (base $12,940.00), ISR 1% = $129.40; IVA declarado $561; total del acuse $690 = 561 + 129.

## Metas

- ISR RESICO del mes:
  - base = ingresos **cobrados** en el mes (misma fecha de pago que el cierre de IVA), sin IVA, en MXN;
  - tasa según el total de la base del mes (art. 113-E LISR, se aplica al total, no por tramos):
    - hasta 25,000.00: 1.00%
    - hasta 50,000.00: 1.10%
    - hasta 83,333.33: 1.50%
    - hasta 208,333.33: 2.00%
    - hasta 3,500,000.00: 2.50%
  - menos el ISR retenido por clientes (personas morales) en esas ventas;
  - mínimo 0.
  - Tasas por verificar con el contador o el portal del SAT (pueden cambiar).
- Base de cada venta = `total − vat + vatWithheld + isr` (subtotal menos descuentos, sin IVA); notas de crédito restan.
- Tarjeta del libro "A pagar al SAT · <mes>": total en grande y "IVA $X · ISR $Y" abajo.
- Redondeo a pesos enteros como en la declaración (art. 20 CFF: hasta 50 centavos baja, de 51 a 99 sube). Mi decisión.
- **Mes con acuse = congelado:** la tarjeta y el panel muestran lo declarado (IVA, ISR, total) y no lo calculado. Si lo calculado difiere en más de $1, se avisa ("Declaraste $X, miconta calcula $Y"), sin cambiar nada.
- El acuse gana la columna `isr` (ISR declarado). `parseReceipt.ts` intenta leerlo del bloque de ISR y lo deja vacío si es ambiguo. Si falta y hay `amount` y `vat`, el ISR mostrado es `amount − vat` (marcado "derivado del total"). Mi decisión.
- El panel "Cierre de IVA" pasa a "Pago mensual al SAT" con una sección ISR: base, tasa, retenciones, ISR a pagar.
- Sin régimen 626 en Configuración: el ISR no se calcula y se muestra "Configura tu régimen RESICO (626) para calcular el ISR".
- Corrección: el aviso "Captura tu saldo a favor inicial" no aparece si el saldo arrastrado viene de un acuse.

## No metas

- Declaración anual, otros regímenes, IEPS, actualizaciones y recargos.
- Presentar la declaración por API.

## Anti-metas

- Mostrar como definitivo un cálculo de un mes ya declarado distinto de lo declarado.
- Adivinar el ISR del acuse cuando es ambiguo.

## Restricciones

- Aritmética exacta con `units()`/bigint; redondeo solo al mostrar el monto a capturar.
- Textos en español; permisos del dueño; la columna `isr` se crea a mano en Appwrite y va en `infra/resources.json`.
