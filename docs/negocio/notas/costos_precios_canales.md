# Economía unitaria, precios y canales para vender miconta (México, diciembre 2026)

Supuesto de tipo de cambio en todas las notas: **USD 1 = MXN 20.00**, redondeado a partir del FIX de Banxico del 11 de diciembre de 2026 (19.9222) — [Banxico FIX](https://www.banxico.org.mx/apps/dao-web/4/52/Fix48.html?fecha=11-12-2026). Un artículo de Admiral Markets reporta un FIX de 20.0927 para el 18 de diciembre, que no pude verificar en Banxico — [Admiral Markets](https://admiralmarkets.com/es/analytics/traders-blog/peso-mexicano-dolar-20-pesos-banxico-6-25).

## 1. Planes de infraestructura: Appwrite Cloud y Vercel

### Takeaway
Para vender miconta hay que salir de los planes gratis. Vercel Hobby prohíbe por contrato el uso comercial, y Appwrite Free pausa proyectos inactivos, no tiene respaldos y limita a 2 funciones, justo las que ya usa miconta. El piso realista es Appwrite Pro (desde USD 25) más Vercel Pro (USD 20), unos **USD 45 al mes (≈ MXN 900)** de costo fijo. Los límites incluidos alcanzan para cientos o miles de usuarios, así que el costo variable de infraestructura por usuario es de centavos.

### Cited Findings
- **Appwrite Free:** USD 0; 2 proyectos con recursos compartidos; **2 funciones por proyecto**; 750K ejecuciones al mes; 5 GB de ancho de banda al mes; **2 GB de almacenamiento**; 100 GB-horas; 500K lecturas y 250K escrituras de BD al mes; 75K usuarios (MAU); 1 miembro de equipo; **sin respaldos**; logs de 1 hora; **"Projects pause after 1 week of inactivity"**; sin compromisos de cumplimiento listados. Sin cobro por excedente: el uso se detiene en el límite — [Appwrite pricing.md](https://appwrite.io/pricing.md)
- En Free, al llegar a un límite "el proyecto se congela y la consola queda en solo lectura" hasta que mejoras de plan, quitas recursos o se reinicia el periodo — [Appwrite pricing](https://appwrite.io/pricing)
- **Appwrite Pro:** **desde USD 25 al mes**; 1 proyecto con recursos dedicados (USD 15 por proyecto adicional); **funciones ilimitadas**; 3.5M ejecuciones al mes; 2 TB de ancho de banda al mes; 150 GB de almacenamiento; 1,000 GB-horas; 1.75M lecturas y 750K escrituras de BD al mes; 200K MAU; miembros ilimitados; respaldos diarios con 7 días de retención; logs de 7 días; sin pausa de proyectos; SOC-2, HIPAA y BAA como complemento; SSO a USD 150 al mes por proyecto — [Appwrite pricing.md](https://appwrite.io/pricing.md)
- **Excedentes de Appwrite Pro:** ancho de banda USD 15 por 100 GB; almacenamiento USD 2.8 por 100 GB; ejecuciones USD 2 por 1M; lecturas USD 0.060 por 100K; escrituras USD 0.10 por 100K; usuarios USD 3 por 1,000; GB-hora USD 0.06 — [Appwrite pricing.md](https://appwrite.io/pricing.md)
- En Pro, al llegar a un límite el proyecto sigue funcionando y se cobra el excedente, con avisos al 75 % y 100 %; se puede poner un tope de presupuesto. Appwrite tiene SOC 2 Type II y puede firmar un BAA; solo acepta tarjeta de crédito o débito — [Appwrite pricing](https://appwrite.io/pricing)
- El precio base de Pro subió de USD 15 a USD 25 en 2025. Un post de blog anterior todavía dice "USD 15 por miembro" y 300 GB de ancho de banda: está desactualizado — [resumen de búsqueda con el changelog de Appwrite](https://appwrite.io/changelog/entry/2025-09-01) y [blog de precios de Appwrite](https://appwrite.io/blog/post/appwrite-pricing-update)
- Desde el 30 de abril de 2026 Appwrite aplica límites de Realtime: 250 conexiones concurrentes en Free y 500 en Pro, y 6M mensajes al mes en Pro — [changelog Appwrite 2026-03-19](https://appwrite.io/changelog/entry/2026-03-19) (dato tomado del resumen del buscador; no lo abrí directamente)
- Un usuario del foro reportó una factura Pro de unos USD 56 con uso dentro de los límites. Es un solo reporte, no una regla — [hilo de Appwrite](https://appwrite.io/threads/1535289834086735952)
- La página de precios de Appwrite **no lista regiones** (Frankfurt, NY, etc.) ni un plan "Scale": "Scale" solo aparece como nombre de cómputo dedicado de BD (planes de USD 10 a USD 4,099 al mes) — [Appwrite pricing](https://appwrite.io/pricing)
- **Vercel Hobby:** gratis; 1M invocaciones de funciones; 4 h de CPU activa; 360 GB-h de memoria; 100 GB de Fast Data Transfer; 1M solicitudes CDN; máximo 3 reglas WAF personalizadas; logs de 1 hora; sin compra de uso adicional. Si te pasas, en la mayoría de los casos esperas 30 días — [Vercel Hobby](https://vercel.com/docs/plans/hobby)
- **Términos de Vercel, sección 4:** "You shall only use the Services under a Hobby plan for your personal or non-commercial use." No definen "uso comercial" — [Vercel Terms](https://vercel.com/legal/terms)
- Un equipo Hobby que excede sus límites puede pausarse, y no se reanuda solo al terminar el periodo — [Vercel Fair Use](https://vercel.com/docs/limits/fair-use-guidelines)
- **Vercel Pro:** USD 20 al mes con USD 20 de crédito incluido; después, pago por uso sin tope (se puede administrar el gasto); invocaciones USD 0.60 por 1M; CPU activa desde USD 0.128 por hora; memoria desde USD 0.0106 por GB-h; 40 reglas WAF; asiento de desarrollador USD 20 por usuario al mes — [Vercel pricing](https://vercel.com/pricing); [Vercel Hobby (comparativo Pro)](https://vercel.com/docs/plans/hobby)

### Inferences
- El plan gratuito de Appwrite no sirve para clientes que pagan: un proyecto que se pausa tras una semana sin actividad y no tiene respaldos es un riesgo para datos fiscales. Además, miconta ya usa las 2 funciones permitidas (`leer-cfdi` y `gestionar-usuarios`, según el `CLAUDE.md` del repo), y el CLAUDE.md explica que por eso fusionó dos rutas en una función.
- **Almacenamiento**, la métrica que más pesa. Supuesto propio: 30–60 CFDI al mes por usuario, XML de 5–30 KB más PDF de 50–300 KB ≈ 5–15 MB al mes, o 60–180 MB al año. Con eso, los 2 GB de Free alcanzan para ~10–30 usuarios-año y los 150 GB de Pro para ~800–2,500 usuarios-año. Después cuesta USD 2.8 por 100 GB, es decir ≈ USD 0.005 por usuario al mes.
- **Lecturas de BD:** `useFlujo` carga todas las facturas del usuario (`listSince('0000-01','9999-12')`). Si Appwrite cuenta cada fila leída (no lo verifiqué), un usuario con 600 facturas que abre Finanzas 30 veces al mes leería ~18K filas, y 1.75M lecturas alcanzarían para ~100 usuarios así. El excedente es barato (USD 0.06 por 100K ≈ USD 0.01 por usuario al mes), pero conviene paginar o resumir.
- **Ejecuciones:** los avisos bancarios y las facturas de Muse son quizá 100–500 ejecuciones por usuario al mes, así que las 3.5M de Pro cubren más de 7,000 usuarios.
- **Costo de infraestructura por nivel** (sin IA, sin pagos):
  - 1–50 usuarios: Appwrite Pro USD 25 + Vercel Pro USD 20 = **USD 45 al mes ≈ MXN 900** (entre MXN 18 y MXN 900 por usuario, según cuántos haya).
  - 100–1,000 usuarios: el mismo fijo más excedentes pequeños, ≈ USD 45–80 al mes (de MXN 1.6 a MXN 9 por usuario). Estimación propia.
  - Más de 1,000 usuarios: el costo empieza a crecer con el almacenamiento, el ancho de banda (los PDF) y las lecturas. Sigue siendo mucho menor que el costo de IA y la comisión de pago.
- Telegram Bot API y Web Push (VAPID, servicios de push del navegador) no tienen costo directo conocido. No lo verifiqué en esta ronda.

### Gaps
- No pude confirmar las regiones de Appwrite Cloud ni si existe una región en México o LatAm. El repo muestra que el proyecto actual corre en `sfo` (San Francisco). Tampoco revisé el cumplimiento de la LFPDPPP mexicana al alojar datos fiscales en EE. UU.
- No confirmé si Appwrite Free permite uso comercial en sus términos de servicio.
- No confirmé cómo cuenta Appwrite las "lecturas de BD": por fila devuelta o por consulta.
- Vercel no publica el precio de su "Flat Rate CDN" en Pro.

## 2. Costo de IA por usuario activo (consejero con Claude)

### Takeaway
Con el modelo actual (`claude-opus-5-5`, USD 4 / USD 20 por millón de tokens) y un uso típico (resumen diario más ~3 preguntas por semana en Telegram), el costo estimado es de **USD 3–5 por usuario activo al mes (≈ MXN 60–95)**. Esa cifra se come gran parte de una suscripción de MXN 99–199. Con Sonnet 5.6 baja a la mitad (≈ USD 1.5–2.5). Con Haiku 5.5 queda en **≈ USD 0.10–0.15 (≈ MXN 2–3)**. Caché y Batch API bajan más los tres. Son estimaciones propias que hay que medir con `response.usage` antes de fijar el precio.

### Cited Findings
- **Precios oficiales de Anthropic** (USD por millón de tokens, entrada / salida) — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing.md):
  - **Claude Opus 5.5:** USD 4 / USD 20; lectura de caché USD 0.20 (0.05×); escritura de caché de 5 min USD 5.
  - **Claude Opus 5.6** (el más reciente): mismo precio que Opus 5.5.
  - **Claude Sonnet 5.6 / 5.5:** USD 2 / USD 10; lectura de caché USD 0.10.
  - **Claude Haiku 5.5:** USD 0.10 / USD 0.50 para prompts de hasta 100K tokens (USD 0.50 / USD 2.50 arriba de eso); lectura de caché USD 0.01.
  - **Claude Haiku 4.5:** USD 1 / USD 5.
- La **Batch API** da 50 % de descuento en entrada y salida (Opus 5.5 USD 2 / USD 10; Sonnet 5.6 USD 1 / USD 5; Haiku 5.5 USD 0.05 / USD 0.25), y se combina con los descuentos de caché — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing.md)
- Usar herramientas agrega ~286 tokens de system prompt por solicitud en Opus 5.5 y Haiku 5.5, más las definiciones de herramientas y sus resultados — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing.md)
- Los modelos Claude 4.7 en adelante usan un tokenizador que produce **~30 % más tokens** para el mismo texto — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing.md)
- La API no tiene nivel gratuito; la compra mínima de créditos es de USD 5 — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing.md)
- Fijar inferencia en EE. UU. (`inference_geo: "us"`) multiplica el precio por 1.1 — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing.md)
- En el repo, `server/consejero.ts` usa `claude-opus-5-5`, `max_tokens: 16000` y `effort: 'medium'`, con un lazo de herramientas de máximo 8 vueltas. El historial de Telegram guarda 6 vueltas (máximo 8 KB). Fuente: código del proyecto (`/home/user/miconta/server/consejero.ts`, `CLAUDE.md`).

### Inferences
- **Supuestos de uso por usuario activo al mes** (propios; hay que medirlos):
  - Resumen diario (cron): ~3 llamadas por día dentro del lazo de herramientas, ~6K tokens de entrada por llamada (system prompt, panorama, resultados), ≈ 18K de entrada y ~2K de salida (pensamiento y texto) por día. Al mes: ≈ 540K de entrada y 60K de salida.
  - Preguntas en Telegram: ~12 al mes (3 por semana), ~2–3 vueltas cada una, ~20K de entrada y ~1.5K de salida por pregunta. Al mes: ≈ 240K de entrada y 18K de salida.
  - **Total ≈ 780K tokens de entrada y ≈ 80K de salida por usuario al mes.**
- **Costo estimado por usuario activo al mes:**
  - Opus 5.5 sin caché: 0.78 × 4 + 0.08 × 20 ≈ **USD 4.7 (MXN 94)**.
  - Opus 5.5 con caché (≈60 % de la entrada leída de caché a 0.05×): ≈ **USD 3.0–3.3 (MXN 60–66)**.
  - Opus 5.5 con el resumen diario por Batch API (−50 % en esa parte): ≈ USD 2.2–2.5.
  - Sonnet 5.6 sin caché: ≈ **USD 2.4 (MXN 47)**; con caché ≈ USD 1.5.
  - Haiku 5.5 sin caché: 0.78 × 0.10 + 0.08 × 0.50 ≈ **USD 0.12 (MXN 2.4)**.
  - Usuario intenso (1 pregunta al día): la entrada sube a ~1.2M y la salida a ~105K. Opus ≈ USD 7, Sonnet ≈ USD 3.5, Haiku ≈ USD 0.17.
- Con Opus, el consejero cuesta casi lo mismo que un plan de Konta "Visor Fiscal" (MXN 50, ver sección 4). Para un plan básico de MXN 99–149 conviene usar **Haiku 5.5 o Sonnet 5.6 por defecto** y dejar Opus para un plan premium, o limitar las preguntas al mes. Hay que comparar la calidad con un conjunto de evaluación, porque el costo se mide por tarea completada, no por solicitud.
- El resumen diario puede hacerse una vez por usuario en Batch (de forma asíncrona, en la madrugada), lo que reduce su costo a la mitad.

### Gaps
- No hay mediciones reales de tokens del consejero: las cifras de arriba son supuestos. El dueño puede sacar el costo real de los registros `usage` de cada respuesta o de la consola de Anthropic.
- No evalué si la calidad de Haiku 5.5 o Sonnet 5.6 alcanza para el razonamiento fiscal del consejero.

## 3. Procesamiento de pagos en México para suscripciones

### Takeaway
Cobrar una suscripción con tarjeta en México cuesta entre **~2.9 % + MXN 2.5–3 (Openpay, Conekta)** y **~3.6 % + MXN 3 más 0.7 % de Billing (Stripe)**, más IVA sobre la comisión en varios casos. Para un plan de MXN 149, eso son **MXN 7–11 por cobro (5–7.5 %)**. OXXO no sirve para cobros recurrentes automáticos. Apple y Google cobran 15 % en suscripciones, y miconta lo evita porque ya es una PWA instalable.

### Cited Findings
- **Stripe México** — [Stripe MX pricing](https://stripe.com/mx/pricing):
  - Tarjetas nacionales: 3.6 % + MXN 3.00 por transacción exitosa. Tarjetas internacionales: la página da 3.6 % + MXN 3.00 en la sección de Terminal; no hay tarifa en línea separada.
  - OXXO: 4 % + MXN 3.00. Transferencias bancarias: MXN 7.00 + IVA.
  - **Stripe Billing (suscripciones): 0.7 % del volumen de suscripciones.**
  - La página no dice si se suma IVA a las comisiones de tarjeta, ni menciona MSI ni contracargos.
- **Mercado Pago (Link de pago):** tarjeta, débito, saldo y SPEI a 3.49 % + MXN 4.00 si el dinero se libera al instante, 3.19 % + MXN 4.00 a 7 días y 2.95 % + MXN 4.00 a 30 días. Una página dice "+ IVA" sobre el fijo y otras no; los MSI cuestan aparte (por ejemplo, 24 MSI a 27.29 % + IVA). Mercado Pago ofrece "Planes de suscripción", pero no encontré una tarifa específica para ese producto — [Mercado Pago Link de pago](https://www.mercadopago.com.mx/herramientas-para-vender/link-de-pago); [Mercado Pago ayuda](https://www.mercadopago.com.mx/ayuda/3529). La página oficial de costos (`/costs-section`) devolvió 403.
- **Openpay (BBVA):** 2.9 % + MXN 2.5 en Visa y Mastercard (Amex igual en un documento), "más impuestos"; MSI de 3.80 % a 9.80 % adicional según plazo, con cifras que no coinciden entre fuentes; no encontré cargo específico por cobros recurrentes — [Openpay pricing](https://site.openpay.mx/en/pricing.html); [documento Openpay](https://documents.openpay.mx/en/?p=2251)
- **Conekta:** 2.9 % + MXN 3 en tarjetas nacionales y MXN 7 por SPEI, como promoción para cuentas aprobadas entre el 24 de noviembre de 2026 y el 15 de enero de 2027 (hasta MXN 400K al mes); otra fuente cita 3.4 % + MXN 3. No encontré el tarifario oficial — [Mobile Time, 17-12-2026](https://mobiletime.la/noticias/17/12/2026/cobrar-con-tarjeta-conekta/); [Guía de Software](https://www.guiadesoftware.com/blog/mejor-pasarela-pago-mexico)
- **OXXO Pay:** Conekta vendió a FEMSA en 2024 la operación de OXXO Pay. Un artículo de diciembre de 2026 dice que Conekta y Openpay ya no listan OXXO. El efectivo es poco práctico para cobros recurrentes — [resumen de búsqueda, Mobile Time](https://mobiletime.la/noticias/17/12/2026/cobrar-con-tarjeta-conekta/); [Quasa](https://quasa.io/es/media/openpay-o-conekta-en-mexico-el-efectivo-cambia-cual-cobra-menos)
- **Clip:** no encontré tarifas en línea de Clip para suscripciones en esta ronda.
- **Apple App Store:** 15 % con el Small Business Program (hasta USD 1M al año, requiere inscripción); en suscripciones, 15 % después del primer año pagado aunque no te inscribas. **Google Play:** 15 % en suscripciones desde el primer día. No encontré reglas específicas para México — [Adapty](https://adapty.io/es/blog/programa-de-pequenas-empresas-de-la-app-store/); [RevenueCat](https://www.revenuecat.com/blog/engineering/small-business-program); [MacRumors (Google 15 %)](https://www.macrumors.com/2021/10/21/google-lowers-play-store-subscription-fee/)

### Inferences
- **Comisión por cobro mensual** (sin IVA sobre la comisión; súmale 16 % si aplica):

  | Plan (precio con IVA) | Stripe (3.6 % + 3 + 0.7 %) | Mercado Pago al instante (3.49 % + 4) | Openpay (2.9 % + 2.5) |
  |---|---|---|---|
  | MXN 99 | ≈ MXN 7.3 | ≈ MXN 7.5 | ≈ MXN 5.4 |
  | MXN 149 | ≈ MXN 9.4 | ≈ MXN 9.2 | ≈ MXN 6.8 |
  | MXN 199 | ≈ MXN 11.6 | ≈ MXN 10.9 | ≈ MXN 8.3 |
  | MXN 1,490 al año | ≈ MXN 67 | ≈ MXN 56 | ≈ MXN 46 |

- El cargo fijo (MXN 2.5–4) pesa mucho en precios bajos. **El pago anual baja la comisión efectiva** de ~6 % a ~3.5–4.5 %, así que conviene dar un incentivo para pagar el año.
- Si el precio al público ya incluye IVA, el ingreso neto de un plan de MXN 149 es MXN 128.45 antes de comisión. Supuesto: el vendedor está inscrito y traslada IVA. Hay que confirmarlo con un contador.
- Stripe es lo más sencillo de integrar (Billing maneja reintentos, facturas y portal del cliente) pero es el más caro. Mercado Pago tiene la ventaja de la confianza del usuario mexicano y es lo que usa el propio dueño.
- Como PWA, miconta puede cobrar por web sin pagar el 15 % de las tiendas de apps. Publicarla en App Store o Play obligaría a usar la facturación de la tienda dentro de la app (regla general; no revisé las excepciones para México).

### Gaps
- No encontré las tarifas oficiales y vigentes de Mercado Pago "Planes de suscripción", Conekta ni Clip, y no está claro si las comisiones de Stripe MX llevan IVA.
- No encontré costos de contracargos ni de fallas de cobro recurrente en México (cobros declinados, involuntary churn).

## 4. Precios de referencia, conversión freemium y churn

### Takeaway
Los productos fiscales mexicanos se reparten en tres escalones: **visor o herramientas MXN 50–300 al mes**, **facturación MXN 150–300**, y **contabilidad con declaraciones hechas por un equipo MXN 700–1,750 + IVA**. miconta, sin contador humano, cabe en el rango **MXN 99–249 al mes**, con descuento anual. Los benchmarks dicen que freemium convierte ~2–5 % y que los productos de menos de USD 25 al mes pierden ~5–7 % de clientes al mes. Son cifras de agregadores de calidad media.

### Cited Findings
- **Konta:** Contabilidad Asistida MXN 749 al mes + IVA (declaración mensual incluida, anual con costo extra); Personalizado MXN 1,749 al mes + IVA (mensual y anual incluidas, asesor personalizado); Facturación Premium MXN 150 al mes (40 facturas); **Visor Fiscal MXN 50 al mes** (sincroniza facturas con el SAT). Ofrece pago mensual, semestral y anual sin publicar el descuento — [Konta precios](https://konta.com/precios)
- **Alegra:** Plan Contador MXN 990 al mes + IVA, con RFC ilimitados — [resumen de búsqueda, blog Alegra](https://blog.alegra.com/mexico/mejor-software-para-empresas-en-mexico/)
- **Zoho Books México:** desde MXN 299 por organización al mes — [Zoho Books MX](https://www.zoho.com/es-mx/books/pricing/)
- **Heru** (fiscal tech para independientes y RESICO): no encontré su precio publicado. Un artículo dice que llevaba 10 meses seguidos de rentabilidad hasta mayo de 2026 — [Emprendedor](https://emprendedor.com/heru-ia-impuestos-mexico-sat-stiven-rodriguez/)
- **Conversión freemium:** ChartMogul considera 3–5 % "bueno" y 8–12 % "excelente" en self-serve; First Page Sage promedia 3.7 % (datos 2021–2025) — [ChartMogul Conversion Report](https://chartmogul.com/reports/saas-conversion-report/); resumen de búsqueda de [Userpilot](https://userpilot.com/blog/freemium-saas/). ChartMogul también dice que B2B convierte algo mejor que B2C o híbrido.
- **RevenueCat 2026 (apps de suscripción):** conversión de prueba a pago al día 35 de **10.7 % con paywall duro vs. 2.1 % con freemium**; retención anual similar (28 % vs. 27 %); pruebas de 17–32 días convierten a una mediana de 42.5 %. Norteamérica rinde 2.5–5× más que las regiones más débiles; no encontré cifras específicas de LatAm en 2026 — [RevenueCat SOSA 2026](https://www.revenuecat.com/state-of-subscription-apps-2026/); [RevenueCat benchmarks 2026](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026)
- **Churn (calidad media, agregadores):** SaaS para PyMEs con clientes de menos de USD 25 al mes ≈ **5–7 % mensual**; otros dicen 2–4 % o 6.4 % mensual; B2C de consumo 6.5–8 % mensual en algunas verticales — [Stealth Agents](https://stealthagents.com/research/saas-churn-rate-statistics-2026); [Shno](https://www.shno.co/marketing-statistics/saas-churn-benchmarks-statistics). ChartMogul indica que a los negocios B2C les cuesta tener retención bruta mayor a 85 % y que pocos con ARPA menor a USD 10 al mes la logran — [ChartMogul retention report](https://chartmogul.com/reports/saas-retention-the-ai-churn-wave/)
- **Recurly** publica benchmarks de churn actualizados a julio de 2026, pero solo obtuve la cifra de la cohorte enterprise — [Recurly churn benchmarks](https://www.recurly.com/research/churn-rate-benchmarks)
- RevenueCat (citado por heise): el 95 % de los clientes anuales que cancelan nunca vuelven — [heise](https://heise.de/-11310636)

### Inferences
- **Precio sugerido** (inferencia):
  - **Gratis** limitado (por ejemplo, el libro mensual y el cierre de IVA sin consejero ni avisos bancarios) o una prueba de 14–30 días. RevenueCat sugiere que una prueba con paywall convierte mucho más que freemium.
  - **Básico MXN 99–149 al mes** (cierre IVA/ISR RESICO, importación masiva del SAT, Finanzas).
  - **Pro MXN 199–299 al mes** (consejero IA en Telegram, avisos bancarios, MCP).
  - **Anual ≈ 2 meses gratis** (por ejemplo, MXN 1,490 o MXN 1,990).
- Queda claramente por debajo de un despacho o de Konta Asistida (MXN 749 + IVA), y arriba del "visor" de MXN 50 porque calcula y prepara la declaración.
- **Economía unitaria de un plan de MXN 149 al mes** (estimación):
  - Ingreso neto sin IVA ≈ MXN 128.
  - Pago ≈ −MXN 7–11.
  - IA: Haiku ≈ −MXN 3, Sonnet ≈ −MXN 30–47, Opus ≈ −MXN 60–95.
  - Infraestructura ≈ −MXN 2–18 (según escala).
  - **Margen de contribución:** ≈ MXN 100–115 con Haiku, ≈ MXN 40–85 con Sonnet, ≈ MXN 0–50 con Opus.
- Con churn de 5–7 % mensual, la vida media de un cliente es de ~14–20 meses. El LTV bruto con Haiku sería ≈ MXN 1,400–2,300 (≈ USD 70–115), lo que pone un techo de CAC de ~USD 25–40 para un LTV:CAC de 3:1.
- Si se cobra el consejero con Opus en el plan básico, el margen casi desaparece. Por eso el modelo y el precio van juntos.

### Gaps
- No encontré precios publicados de Heru, Contalink, SAT Fácil u otros competidores directos de RESICO persona física, ni del honorario típico de un contador para un RESICO persona física (otro investigador cubre la competencia).
- No hay benchmarks de churn ni conversión específicos para México o LatAm en SaaS fiscal B2C.

## 5. Canales de adquisición y CAC

### Takeaway
No encontré datos confiables de CAC para fintech o SaaS fiscal B2C en México. Las únicas cifras (Ualá USD 20–30 por usuario; Clip USD 80–100 por comercio) vienen de un glosario poco confiable. Los canales más prometedores para un fundador solo son de bajo costo: contenido fiscal propio (TikTok, YouTube, Instagram) en temporadas de declaración, alianzas o comisiones con contadores (Alegra y Konta tienen planes "contador"), y comunidades de freelancers.

### Cited Findings
- Benchmarks de CAC en LatAm (poco confiables, con inconsistencias internas en la fuente): Ualá USD 20–30 por usuario; Clip USD 80–100 por comercio con LTV:CAC 4:1 — [Ecosistema Startup glosario](https://ecosistemastartup.com/glosario/cac/)
- La CMO de Bitso dice que México es el país con más fraude en descargas, lo que infla el gasto de adquisición pagada si no se filtra. Bitso dejó de optimizar solo por CAC y mide ROI por cohorte a 6 meses — [GrowthTalent](https://www.growthtalent.org/insights/regina-moreno-de-bitso-por-que-cac-ya-no-importa-y-roi-es-el-futur)
- Las fintech mexicanas priorizan ahora rentabilidad sobre crecimiento (julio de 2026) — [Eje Central](https://www.ejecentral.com.mx/nuestro-eje/fintech-cambian-de-estrategia-la-rentabilidad-desplaza-al-crecimiento-acelerado)
- Alegra vende un "Plan Contador" (MXN 990 + IVA, RFC ilimitados): los contadores que atienden a muchos contribuyentes son un segmento comprador y un canal — [blog Alegra](https://blog.alegra.com/mexico/mejor-software-para-empresas-en-mexico/)
- Los creadores de contenido y freelancers mexicanos deben inscribirse como personas físicas con actividad empresarial o profesional y pueden elegir RESICO. Medios como Forbes MX, Expansión y El Contribuyente publican guías fiscales para ellos, lo que muestra demanda de contenido sobre el tema — [Expansión](https://expansion.mx/economia/2022/04/14/pagan-impuestos-los-youtubers-tiktokers); [El Contribuyente](https://www.elcontribuyente.mx/2025/10/influencers-y-sat-guia-practica-para-declarar-ingresos-elegir-regimen-y-evitar-errores-fiscales/); [IDC Online](https://idconline.mx/fiscal-contable/2026/01/21/influencers-regimen-fiscal-y-obligaciones)
- ChartMogul publica un reporte de go-to-market con datos sobre canales en SaaS temprano — [ChartMogul GTM report](https://chartmogul.com/reports/saas-go-to-market-report/) (no extraje cifras).

### Inferences
- Con un techo de CAC de ~USD 25–40 (sección 4), **la publicidad pagada en redes probablemente no es rentable** para un plan de MXN 99–149, sobre todo con el fraude de descargas en México. Los canales orgánicos y de referidos son la vía realista para un fundador solo.
- Canales posibles, en orden de costo:
  1. Contenido propio corto sobre RESICO, cierres de IVA, MSI y "cómo leer tu acuse", con picos en abril (anual de personas físicas) y cada día 17 (pago mensual).
  2. Programa de referidos (un mes gratis por amigo).
  3. Alianzas con contadores independientes: una licencia multi-RFC o una comisión recurrente del 20–30 % (cifra propia, no sourced).
  4. Patrocinios puntuales con creadores fiscales medianos.
  5. Comunidades: grupos de freelancers, Platzi, foros de desarrolladores y diseñadores que facturan al extranjero.
- El **contador como cliente** (multi-RFC) quizá vale más que el consumidor final: menor churn, ARPA más alto y menos comisión por cobro.

### Gaps
- No encontré cifras confiables de CAC por canal para México (Meta, TikTok Ads, Google) en fintech o SaaS fiscal, ni tarifas típicas de patrocinio con creadores fiscales mexicanos (CPM o costo por video).
- No identifiqué con fuentes a los principales creadores fiscales en TikTok o YouTube México ni su audiencia.

## 6. Vender el negocio o el código: múltiplos de micro-SaaS

### Takeaway
Los micro-SaaS se venden por **~2–4× los ingresos anuales** o **~3–4× la utilidad del dueño (SDE)** en marketplaces como Acquire.com y Flippa. Sin ingresos, no hay múltiplo que aplicar. Un producto usado solo por su creador vale poco como negocio y se vendería como activo de código o "starter kit", a un precio que no encontré documentado. Con 100 clientes a MXN 149, el ARR sería ≈ USD 9K y la venta quizá USD 18–36K.

### Cited Findings
- Análisis de 651 listados en Acquire.com (BigIdeasDB): cierres a una **mediana de 3.9× la utilidad (SDE)** en 2024 y 2025 para valuaciones menores a USD 10M; un listado típico pide ~2× ingresos; ingreso anual mediano de USD 121,500. Son mayormente precios de lista, de un proveedor con intereses comerciales — [BigIdeasDB State of Small SaaS Valuations 2026](https://bigideasdb.com/state-of-saas-valuations-2026)
- SaaS bootstrapped con menos de USD 1M de ARR: **2.5–4× ingresos anuales**, o 4–6× SDE si depende del dueño — [Beancount.io (julio 2026)](https://beancount.io/es/blog/2026/07/11/bootstrapped-saas-valuation-multiples-2026-acquire-com-indie-founders-guide)
- Rango de 2–3× ingresos o 3–7× utilidad en marketplaces de adquisición — [BigIdeasDB guía 2026](https://bigideasdb.com/saas-valuation-guide-2026)
- Flippa: promedio de 2.7× utilidad para SaaS en 2025 (dato tomado del resumen del buscador); los múltiplos privados se descuentan 30–50 % frente a los públicos — [BigIdeasDB](https://bigideasdb.com/saas-valuation-multiples-2026)
- La retención y la concentración de clientes pueden mover el múltiplo un punto entero entre negocios con el mismo ARR — [BigIdeasDB](https://bigideasdb.com/state-of-saas-valuations-2026)
- FE International publica guías de múltiplos y churn para SaaS — [FE International múltiplos](https://www.feinternational.com/blog/saas-valuation-multiples); [FE International churn](https://www.feinternational.com/blog/saas-churn-rate-benchmark) (no extraje cifras).

### Inferences
- **Escenarios** (supuesto: MXN 20 por USD; precio de MXN 149 al mes; múltiplo de 2–4× ARR):

  | Clientes que pagan | MRR | ARR | Valor de venta |
  |---|---|---|---|
  | 0 (solo el dueño) | — | — | Sin múltiplo: valor de activo o código (gap) |
  | 100 | MXN 14,900 ≈ USD 745 | ≈ USD 8.9K | ≈ **USD 18–36K (MXN 360–720K)** |
  | 500 | ≈ USD 3,700 | ≈ USD 45K | ≈ **USD 90–180K** |
  | 1,000 | ≈ USD 7,450 | ≈ USD 89K | ≈ **USD 180–360K** |

- Hoy (un solo usuario, sin ingresos) la vía de venta más realista es crecer primero a un MRR comprobable y luego listar. Otra opción es licenciar o vender el código a un despacho contable o a una fintech como herramienta interna, a un precio que se negocia y no tiene benchmark público.
- Factores que bajarían el múltiplo en este caso:
  - Dependencia total del dueño, que lo construye y opera solo.
  - Datos fiscales sensibles alojados en EE. UU. y dependencia de proveedores (Appwrite Free/Pro, Vercel, Anthropic).
  - Mercado solo mexicano.
  - Riesgo regulatorio del SAT: el límite de RESICO cambia en 2027, según el CLAUDE.md.

### Gaps
- No encontré precios de venta documentados para código o productos SaaS sin ingresos (pre-revenue) en Acquire.com o Flippa, ni datos oficiales de Acquire.com 2026: las cifras vienen de análisis de terceros.
- No encontré transacciones de SaaS fiscal mexicano pequeño para usar como comparables.
