// Sobres: cómo se reparte lo que queda del mes entre cuentas y si alcanza para
// las tarjetas. Puro y probado; montos en millonésimas `bigint`.

const CENTAVO = 10_000n

// Reparte `base − impuestos` según los porcentajes. Cada parte se redondea
// hacia abajo al centavo y la última absorbe la diferencia, para que la suma
// sea exacta. Si los impuestos superan la base no hay nada que repartir.
export function reparto(
  base: bigint,
  impuestos: bigint,
  regla: { cuentaId: string; porcentaje: number }[],
): { aRepartir: bigint; porCuenta: { cuentaId: string; monto: bigint }[] } {
  const aRepartir = base > impuestos ? base - impuestos : 0n
  let repartido = 0n
  const porCuenta = regla.map((r, i) => {
    const ultima = i === regla.length - 1
    const monto = ultima
      ? aRepartir - repartido
      : ((aRepartir * BigInt(r.porcentaje)) / 100n / CENTAVO) * CENTAVO
    repartido += monto
    return { cuentaId: r.cuentaId, monto }
  })
  return { aRepartir, porCuenta }
}

export function liquidez(
  asignado: bigint,
  gastosTarjeta: bigint,
): { monto: bigint; tono: 'Falta dinero' | 'En ceros' | 'Sobra dinero' } {
  const monto = asignado - gastosTarjeta
  return { monto, tono: monto < 0n ? 'Falta dinero' : monto === 0n ? 'En ceros' : 'Sobra dinero' }
}
