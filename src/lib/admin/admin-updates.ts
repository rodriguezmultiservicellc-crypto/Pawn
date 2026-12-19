/**
 * "Admin updates" (Admin > Admin updates; Eddy, 2026-12-17). What changed in
 * the ADMIN console and in Sol's own rules — billing, plans, limits, the
 * sales CRM, approvals — written for the person who runs Sol. The store-side
 * list is WHATS_NEW (src/lib/help/whats-new.ts): a change goes in ONE of the
 * two, by who it is for. Pure.
 *
 * Newest FIRST. English AND Spanish. `id` = 'YYYY-MM-DD-short-name', unique,
 * never edited. `href` (optional) = the admin page it is about.
 */

export type AdminUpdate = {
  id: string
  /** The day it went live, YYYY-MM-DD. */
  date: string
  href?: string
  en: { title: string; body: string }
  es: { title: string; body: string }
}

export const ADMIN_UPDATES: ReadonlyArray<AdminUpdate> = [
  {
    id: '2026-12-19-admin-instagram',
    date: '2026-12-19',
    href: '/admin/social',
    en: {
      title: 'Instagram: post to Sol’s own account from Admin',
      body: 'A new page, Admin > Instagram. Connect Sol’s own Instagram account (you sign in, share it, then pick it on the page — an account a store uses is never listed), then make a post: 1 to 10 photos you upload and a caption, sent now or at a time you pick. There is no inventory here, only posts. “Coming up” shows what is scheduled (post it now, change the time, edit the caption, cancel), “Posted” links to Instagram, “Not posted” shows what failed and why, with Try again. It needs Sol’s Meta app on Vercel (META_APP_ID, META_APP_SECRET, META_IG_CONFIG_ID), but NOT Meta’s app review: it posts only to accounts of people who have a role on the app. It has not run against Meta yet — expect fixes on the first connect and post.',
    },
    es: {
      title: 'Instagram: publique en la cuenta propia de Sol desde Admin',
      body: 'Una página nueva, Admin > Instagram. Conecte la cuenta de Instagram propia de Sol (inicia sesión, la comparte y luego la elige en la página; una cuenta que usa una tienda nunca aparece) y cree una publicación: de 1 a 10 fotos que usted sube y un texto, enviada ahora o a la hora que elija. Aquí no hay inventario, solo publicaciones. “Próximas” muestra lo programado (publicar ahora, cambiar la hora, editar el texto, cancelar), “Publicadas” enlaza a Instagram y “No publicadas” muestra lo que falló y por qué, con Intentar otra vez. Hace falta la aplicación de Meta de Sol en Vercel (META_APP_ID, META_APP_SECRET, META_IG_CONFIG_ID), pero NO la revisión de Meta: solo publica en cuentas de personas que tienen un rol en la aplicación. Todavía no se ha probado contra Meta; espere ajustes en la primera conexión y publicación.',
    },
  },
  {
    id: '2026-12-19-social-posting-switch',
    date: '2026-12-19',
    href: '/admin/tenants',
    en: {
      title: 'Instagram: a store connects its own account (step 1)',
      body: 'A new switch on Admin > Tenants > a store > Modules: “Social posting (Instagram)”. On = the owner sees Settings → Instagram and can connect the store’s own Instagram professional account. It needs Sol’s own Meta app on Vercel first (META_APP_ID, META_APP_SECRET, META_IG_CONFIG_ID) — until then the page says “not set up yet”. Posting pieces from inventory is the next step. Stores other than your own need Meta’s app review.',
    },
    es: {
      title: 'Instagram: la tienda conecta su propia cuenta (paso 1)',
      body: 'Un interruptor nuevo en Admin > Tenants > una tienda > Modules: “Publicar en redes (Instagram)”. Encendido = el dueño ve Configuración → Instagram y puede conectar la cuenta profesional de Instagram de la tienda. Primero hace falta la aplicación de Meta propia de Sol en Vercel (META_APP_ID, META_APP_SECRET, META_IG_CONFIG_ID); hasta entonces la página dice “todavía no está configurado”. Publicar piezas del inventario es el paso siguiente. Las tiendas que no son suyas necesitan la revisión de Meta.',
    },
  },
  {
    id: '2026-12-19-marketing-campaign-resubmit',
    date: '2026-12-19',
    href: '/admin/tenants',
    en: {
      title: 'Fix and send again a rejected marketing campaign',
      body: 'When the carriers reject a store’s MARKETING campaign (Admin > Tenants > a store > Texting), the card now shows the form again, filled with what was sent, and “Fix and send again”: Sol deletes the rejected campaign at Twilio and registers a new one on the same Messaging Service and number (Twilio’s campaign fee applies again). The rejected one stays on record. The form now refuses words carriers read as non-marketing — store hours, reminders, pickups, account or payment notices.',
    },
    es: {
      title: 'Corregir y enviar de nuevo una campaña de marketing rechazada',
      body: 'Cuando los operadores rechazan la campaña de MARKETING de una tienda (Admin > Tenants > una tienda > Texting), la tarjeta vuelve a mostrar el formulario, lleno con lo que se envió, y “Corregir y enviar de nuevo”: Sol borra la campaña rechazada en Twilio y registra una nueva en el mismo Messaging Service y número (Twilio vuelve a cobrar su tarifa de campaña). La rechazada queda en el registro. El formulario ahora rechaza palabras que los operadores leen como no marketing — horario de la tienda, recordatorios, recogidas, avisos de cuenta o de pago.',
    },
  },
  {
    id: '2026-12-19-retell-transfer-schedule',
    date: '2026-12-19',
    href: '/admin/tenants',
    en: {
      title: 'AI phone: transfer to different numbers by day and time',
      body: 'The AI phone answering card takes rows of days, a time window and a number. At the start of each call Retell asks Sol which number applies on the store’s clock; outside every row the transfer number (else the store’s phone) is used, and if Sol does not answer the agent falls back to it too. Press “Save and send to Retell” after a change — it also sets Sol’s inbound webhook on the AI number and adds the live repair lookup for stores with repairs.',
    },
    es: {
      title: 'IA del teléfono: transferir a otros números según el día y la hora',
      body: 'La tarjeta del contestador con IA acepta filas de días, un horario y un número. Al empezar cada llamada Retell le pregunta a Sol qué número corresponde con el reloj de la tienda; fuera de todas las filas se usa el número de transferencia (o el teléfono de la tienda), y si Sol no responde el agente también usa ese. Pulse “Guardar y enviar a Retell” después de un cambio — también pone el webhook de entrada de Sol en el número de IA y agrega la consulta de reparaciones en vivo para las tiendas con reparaciones.',
    },
  },
  {
    id: '2026-12-18-retell-transfer-number',
    date: '2026-12-18',
    href: '/admin/tenants',
    en: {
      title: 'Choose where the AI phone agent transfers a caller',
      body: 'The AI phone answering card has a new “Transfer calls to” number: when a caller asks for a person, the AI transfers them there. Blank = the store’s phone, as before. Set it whenever the store’s line is forwarded to the AI number (otherwise the transfer rings the AI again), then press “Save and send to Retell”. It can never be the AI number itself.',
    },
    es: {
      title: 'Elegir a dónde transfiere la IA del teléfono',
      body: 'La tarjeta del contestador con IA tiene un nuevo número “Transferir llamadas a”: cuando alguien pide hablar con una persona, la IA lo transfiere ahí. En blanco = el teléfono de la tienda, como antes. Póngalo cuando la línea de la tienda esté desviada al número de IA (si no, la transferencia vuelve a sonar en la IA) y pulse “Guardar y enviar a Retell”. Nunca puede ser el mismo número de IA.',
    },
  },
  {
    id: '2026-12-18-retell-send-prompt',
    date: '2026-12-18',
    href: '/admin/tenants',
    en: {
      title: 'Send a store’s AI phone prompt to Retell from Sol',
      body: 'The AI phone answering card (Admin > Tenants > a store > Modules) now holds what the AI says, filled in from the store’s own details. “Save and send to Retell” writes it onto the store’s agent with the greeting, end call, transfer to the store’s phone, Sol’s webhook and the post-call fields, publishes it, and points the store’s AI number at it — no editing in Retell’s dashboard.',
    },
    es: {
      title: 'Enviar desde Sol las instrucciones del contestador con IA a Retell',
      body: 'La tarjeta del contestador con IA (Admin > Tenants > una tienda > Módulos) ahora guarda lo que dice la IA, llenado con los datos de la tienda. “Guardar y enviar a Retell” lo escribe en el agente de la tienda con el saludo, terminar la llamada, pasar al teléfono de la tienda, el webhook de Sol y los campos posteriores a la llamada, lo publica y apunta el número de IA de la tienda a él — sin editar en el panel de Retell.',
    },
  },
  {
    id: '2026-12-18-retell-voice-answering',
    date: '2026-12-18',
    href: '/admin/tenants',
    en: {
      title: 'AI phone answering through RMS’s Retell account',
      body: 'Admin > Tenants > a store > Modules has a new “AI phone answering (Retell)” card: turn it on, type the store’s Retell agent ID and AI number, and paste the webhook URL it shows into the agent in Retell (with the post-call fields caller_name, message, escalated). Put RMS’s Retell API key — the one with the webhook badge — on Vercel as RETELL_API_KEY first. It is a paid add-on: set its price on Admin > Add-ons billing (blank = not billed). System health shows whether the key is set.',
    },
    es: {
      title: 'Contestador con IA con la cuenta de Retell de RMS',
      body: 'Admin > Tenants > una tienda > Módulos tiene una nueva tarjeta “Contestador telefónico con IA (Retell)”: enciéndalo, escriba el ID del agente de Retell de la tienda y su número de IA, y pegue la URL del webhook que muestra en el agente en Retell (con los campos caller_name, message, escalated). Primero ponga en Vercel la clave de la API de Retell de RMS — la que tiene la insignia de webhook — como RETELL_API_KEY. Es un complemento de pago: ponga su precio en Admin > Cobro de complementos (en blanco = no se cobra). Salud del sistema muestra si la clave está puesta.',
    },
  },
  {
    id: '2026-12-18-twilio-balance-guard',
    date: '2026-12-18',
    href: '/admin/text-credit',
    en: {
      title: 'Campaign texts wait when RMS’s Twilio balance is low',
      body: 'Auto-recharge stays off. Before sending, Sol reads RMS’s Twilio balance (with Sol’s own key) and sends only what fits above the amount kept for everything else — Luna Azul, reminders, receipts ($20 to start; Admin > Text credit > Keep on RMS’s Twilio). When it does not fit, or the balance cannot be read, campaign texts WAIT: nothing is lost or charged, the store sees “waiting on Sol”, and you get one email. Add funds in Twilio and they go out again within a minute. The balance shows on Admin > Text credit.',
    },
    es: {
      title: 'Los mensajes de campañas esperan cuando el saldo de Twilio de RMS está bajo',
      body: 'La recarga automática sigue apagada. Antes de enviar, Sol lee el saldo de Twilio de RMS (con la clave propia de Sol) y envía solo lo que cabe por encima de lo que se guarda para todo lo demás — Luna Azul, recordatorios, recibos ($20 para empezar; Admin > Crédito de textos > Dejar en Twilio de RMS). Si no cabe, o no se puede leer el saldo, los mensajes de campañas ESPERAN: no se pierde ni se cobra nada, la tienda ve “esperando a Sol” y usted recibe un correo. Agregue fondos en Twilio y salen otra vez en un minuto. El saldo se ve en Admin > Crédito de textos.',
    },
  },
  {
    id: '2026-12-18-text-campaign-cost-check',
    date: '2026-12-18',
    href: '/admin/text-credit',
    en: {
      title: 'Text campaigns: $0.025 a part and a cost check',
      body: 'The price per SMS part is now $0.025 (it was $0.02). Admin > Text credit has a new Cost check: every hour Sol asks Twilio what each campaign text really counted and cost, adds each day’s carrier fees (Twilio bills them apart), and shows per campaign what the store paid, what Twilio charged and the margin. It turns red when a campaign lost money, and it says when Twilio counted more parts than the store paid for. RMS’s Twilio balance is filled by hand (no auto-recharge): before a big campaign, make sure it covers the texts — every store’s subaccount spends from it, and Luna Azul texts from it too. If it runs out, Twilio stops ALL texting.',
    },
    es: {
      title: 'Campañas de textos: $0.025 por parte y revisión de costos',
      body: 'El precio por parte de SMS ahora es $0.025 (era $0.02). Admin > Crédito de textos tiene una nueva Revisión de costos: cada hora Sol le pregunta a Twilio cuántas partes contó y cuánto costó de verdad cada mensaje de campaña, suma los cargos de los operadores de cada día (Twilio los cobra aparte) y muestra por campaña lo que pagó la tienda, lo que cobró Twilio y el margen. Se pone en rojo cuando una campaña perdió dinero, y avisa cuando Twilio contó más partes de las que pagó la tienda. El saldo de Twilio de RMS se recarga a mano (sin recarga automática): antes de una campaña grande, asegúrese de que cubra los mensajes — la subcuenta de cada tienda gasta de él, y Luna Azul también envía desde él. Si se acaba, Twilio detiene TODOS los mensajes.',
    },
  },
  {
    id: '2026-12-18-text-campaigns-credit',
    date: '2026-12-18',
    href: '/admin/text-credit',
    en: {
      title: 'Text campaigns, text credit and the marketing registration',
      body: 'Stores can send text campaigns, paid from a prepaid text credit they buy by card on Sol’s Stripe account. Admin > Text credit sets the price per SMS part ($0.025 since the cost check) and the default low-balance email, shows every store’s balance, and adjusts it (give credit, or take unused credit back after a refund by hand). A store can only send once its MARKETING registration is verified: Admin > Tenants > the store > Texting > Marketing texts registers a second Messaging Service, a MARKETING campaign and a new number (RMS pays the number and Twilio’s campaign fees). The SaaS webhook books credit on checkout.session.completed — make sure that event is on the Stripe endpoint.',
    },
    es: {
      title: 'Campañas de textos, crédito de textos y el registro de promociones',
      body: 'Las tiendas pueden enviar campañas de textos, pagadas con un crédito prepagado que compran con tarjeta en la cuenta de Stripe de Sol. Admin > Crédito de textos fija el precio por parte de SMS ($0.025 desde la revisión de costos) y el correo de saldo bajo predeterminado, muestra el saldo de cada tienda y lo ajusta (dar crédito, o quitar crédito sin usar tras un reembolso a mano). Una tienda solo puede enviar cuando su registro de PROMOCIONES está verificado: Admin > Tenants > la tienda > Textos > Textos de promociones registra un segundo Messaging Service, una campaña MARKETING y un número nuevo (RMS paga el número y los cargos de campaña de Twilio). El webhook de SaaS registra el crédito con checkout.session.completed — asegúrese de que ese evento esté en el endpoint de Stripe.',
    },
  },
  {
    id: '2026-12-17-admin-todo',
    date: '2026-12-17',
    href: '/admin/todo',
    en: {
      title: 'A to-do list for what to build next',
      body: 'Admin > To-do is Sol’s list of things to build. Write an item with notes, an area and a priority; move it to Planned, Being built, Done or Dropped. Claude reads this list at the start of every work session, adds what it finds should be done next (marked "Added by Claude") and updates items as it builds them, so you can see what is next without asking.',
    },
    es: {
      title: 'Una lista de pendientes de lo que hay que construir',
      body: 'Admin > Pendientes es la lista de Sol de lo que hay que construir. Escriba un punto con notas, un área y una prioridad; páselo a Planeado, En construcción, Hecho o Descartado. Claude lee esta lista al empezar cada sesión de trabajo, agrega lo que ve que hay que hacer después (marcado "Agregado por Claude") y actualiza los puntos a medida que los construye, para que vea lo que sigue sin tener que preguntar.',
    },
  },
  {
    id: '2026-12-17-texting-switch-sending',
    date: '2026-12-17',
    href: '/admin/tenants',
    en: {
      title: 'Switch a store’s texts to its own registered number',
      body: 'When a store’s texting setup is approved, Admin > Tenants > the store > Texting shows "Switch sending to <number>". Sol checks at Twilio that the number is in the store’s own account and its Messaging Service, then moves sending there in one step and keeps what it used before. It is done once. Turn two-way texting off first if it is on. After switching, send a test text from the store’s Settings > Communications.',
    },
    es: {
      title: 'Cambie los textos de una tienda a su propio número registrado',
      body: 'Cuando la configuración de textos de una tienda está aprobada, Admin > Inquilinos > la tienda > Textos muestra "Cambiar el envío a <número>". Sol comprueba en Twilio que el número está en la cuenta propia de la tienda y en su Messaging Service, luego pasa el envío allí en un paso y guarda lo que usaba antes. Se hace una vez. Si los textos de ida y vuelta están activos, desactívelos primero. Después del cambio, envíe un texto de prueba desde Configuración > Comunicaciones de la tienda.',
    },
  },
  {
    id: '2026-12-17-two-way-addon-whatsapp',
    date: '2026-12-17',
    href: '/admin/billing/websites',
    en: {
      title: 'Two-way texting add-on, with WhatsApp through Kapso',
      body: 'Stores connect their own WhatsApp number (Settings > Communications) through RMS’s Kapso account; Sol needs KAPSO_API_KEY on Vercel (System health shows it). Two-way texting is now billed: ONE "Two-way texting" item while a store has its Text inbox on or WhatsApp connected — save its price ($29) on Admin > Add-ons billing; blank bills nothing. Turning either on charges Stripe first; comp stores pay nothing. RMS’s Kapso Free plan has room for one number (RMS already uses it): upgrade the plan before a store connects.',
    },
    es: {
      title: 'Complemento de mensajes de ida y vuelta, con WhatsApp por Kapso',
      body: 'Las tiendas conectan su propio número de WhatsApp (Ajustes > Comunicaciones) por la cuenta de Kapso de RMS; Sol necesita KAPSO_API_KEY en Vercel (Estado del sistema lo muestra). Los mensajes de ida y vuelta ahora se cobran: UN artículo "Mensajes de ida y vuelta" mientras una tienda tiene su Bandeja de textos activa o WhatsApp conectado — guarde su precio ($29) en Admin > Facturación de complementos; en blanco no cobra nada. Activar cualquiera de los dos cobra primero en Stripe; las tiendas sin costo no pagan. El plan gratis de Kapso de RMS tiene lugar para un número (RMS ya lo usa): suba el plan antes de que una tienda conecte.',
    },
  },
  {
    id: '2026-12-17-texting-setup',
    date: '2026-12-17',
    href: '/admin/tenants',
    en: {
      title: 'Set up texting for a store',
      body: 'Admin > Tenants > a store > Texting registers that store as its own business under Sol in RMS’s Twilio account: its own subaccount, business profile, A2P brand, campaign, Messaging Service and number — a new local number, or an existing number of the account (look it up first; if it is in use, you confirm it stops serving that). You type the legal name, EIN and the authorized representative; the rest is filled from the store. Carriers review the brand, then the campaign (days); a daily check reads their answer, and Continue picks up where it stopped. Sending does not move to the new number yet.',
    },
    es: {
      title: 'Configurar mensajes de texto para una tienda',
      body: 'Admin > Tenants > una tienda > Mensajes de texto registra esa tienda como su propio negocio bajo Sol en la cuenta de Twilio de RMS: su propia subcuenta, perfil del negocio, marca A2P, campaña, Messaging Service y número — un número local nuevo, o un número existente de la cuenta (búsquelo primero; si está en uso, usted confirma que deja de servir a eso). Usted escribe el nombre legal, el EIN y el representante autorizado; lo demás se llena desde la tienda. Los operadores revisan la marca y luego la campaña (días); una revisión diaria lee su respuesta, y Continuar sigue donde se detuvo. El envío todavía no pasa al número nuevo.',
    },
  },
  {
    id: '2026-12-17-extra-location',
    date: '2026-12-17',
    href: '/admin/billing/websites',
    en: {
      title: 'Extra locations can be sold',
      body: 'Admin > Add-ons billing has a new row, “Extra location”. Each store above the locations a plan includes (Chain 3, the other plans 1) is billed at that price on the chain’s bill, from the next bill, with no proration. While the price is blank, the plan’s number is a hard limit: a new branch or a re-enabled store above it is refused, unless you tick “Skip the plan check” on New tenant. No store is ever switched off for being over its plan. Set the price ($69) and press Save on that row.',
    },
    es: {
      title: 'Ya se pueden vender ubicaciones extra',
      body: 'Admin > Facturación de complementos tiene una fila nueva, “Ubicación extra”. Cada tienda por encima de las ubicaciones que incluye un plan (Chain 3, los demás planes 1) se cobra a ese precio en la factura de la cadena, desde la próxima factura, sin prorrateo. Mientras el precio esté en blanco, el número del plan es un límite fijo: una sucursal nueva o una tienda reactivada por encima de él se rechaza, salvo que marque “Omitir la revisión del plan” en Nuevo tenant. Ninguna tienda se apaga nunca por pasarse de su plan. Ponga el precio ($69) y pulse Guardar en esa fila.',
    },
  },
  {
    id: '2026-12-17-contact-address-parts',
    date: '2026-12-17',
    href: '/admin/contact',
    en: {
      title: 'Sol’s address is now in parts, and the label prints three lines',
      body: 'Admin > Contact asks the mailing address as Street, Suite / unit, City, State and ZIP instead of one box. Your mailing label now prints the company, the street, then city, state and ZIP on three lines, so nothing is cut off. The footer, the letters and the marketing websites read the same address.',
    },
    es: {
      title: 'La dirección de Sol ahora va por partes y la etiqueta imprime tres líneas',
      body: 'Admin > Contacto pide la dirección postal como Calle, Suite / unidad, Ciudad, Estado y Código postal en lugar de un solo cuadro. Su etiqueta de correo ahora imprime la compañía, la calle y luego ciudad, estado y código postal en tres líneas, así nada queda cortado. El pie de página, las cartas y los sitios web de mercadeo leen la misma dirección.',
    },
  },
  {
    id: '2026-12-17-jewelry-plan-repair-tracking',
    date: '2026-12-17',
    href: '/admin/billing',
    en: {
      title: 'The Jewelry plan lists repair tracking and ready reminders',
      body: 'Every plan with Repair (Jewelry, Jewelry Suite, Jewelry + Pawn Suite and Chain) now lists “Repair tracking page + ready reminders”, and the Jewelry plan’s description says so. It describes the plan only: a store still turns Repair on with its own switch.',
    },
    es: {
      title: 'El plan Jewelry incluye el seguimiento de reparaciones y los avisos de listo',
      body: 'Todos los planes con Reparaciones (Jewelry, Jewelry Suite, Jewelry + Pawn Suite y Chain) ahora incluyen “Página de seguimiento de reparaciones + avisos de listo”, y la descripción del plan Jewelry lo dice. Solo describe el plan: una tienda sigue activando Reparaciones con su propio interruptor.',
    },
  },
  {
    id: '2026-12-17-website-contact-key',
    date: '2026-12-17',
    href: '/admin/contact',
    en: {
      title: 'The marketing websites read your contact details from here',
      body: 'Admin > Contact has a new box at the bottom, “Key for the marketing websites”. Press “Make the key”, copy it (it is shown once) and save it on Tocoloro’s Vercel as SOL_PLATFORM_API_KEY. From then on the three Sol websites read the company name, phone, email, address, WhatsApp and social links from this page, so a change here reaches them within a few minutes. Opening hours are not kept in Sol: the websites keep their own. The same page also has “Print our mailing label” and the logo.',
    },
    es: {
      title: 'Los sitios web de mercadeo leen sus datos de contacto desde aquí',
      body: 'Admin > Contacto tiene un cuadro nuevo al final, “Clave para los sitios web de mercadeo”. Pulse “Crear la clave”, cópiela (se muestra una sola vez) y guárdela en el Vercel de Tocoloro como SOL_PLATFORM_API_KEY. Desde entonces los tres sitios de Sol leen de esta página el nombre de la compañía, el teléfono, el correo, la dirección, WhatsApp y las redes sociales, así que un cambio aquí les llega en pocos minutos. Los horarios no se guardan en Sol: los sitios conservan los suyos. La misma página tiene también “Imprimir nuestra etiqueta de correo” y el logo.',
    },
  },
  {
    id: '2026-12-17-cancel-countdown',
    date: '2026-12-17',
    en: {
      title: 'A cancelled store sees its days left',
      body: 'When a store has cancelled its subscription, its owner sees a red notice at the top of the dashboard every day: how many days are left, the last day, a reminder to download the data, and a “Keep my subscription” button that opens Billing. It disappears if they keep the subscription.',
    },
    es: {
      title: 'Una tienda que canceló ve los días que le quedan',
      body: 'Cuando una tienda ha cancelado su suscripción, su dueño ve cada día un aviso rojo arriba en el panel: cuántos días quedan, el último día, un recordatorio para descargar sus datos y un botón “Conservar mi suscripción” que abre Facturación. Desaparece si conserva la suscripción.',
    },
  },
  {
    id: '2026-12-17-crm-address-label',
    date: '2026-12-17',
    href: '/admin/crm',
    en: {
      title: 'CRM: print the mailing label',
      body: 'The Letters card on a prospect has an “Address label” button (and one on each letter). It opens the label at its real size: pick the DYMO address label, a larger label, a Zebra 4 × 2, or a #10 envelope, then Print. “Our return address” prints Sol’s own address the same way; the envelope prints both. In the print window choose the label printer, the same paper size, no margins, 100%.',
    },
    es: {
      title: 'CRM: imprima la etiqueta de dirección',
      body: 'La tarjeta de Cartas de un prospecto tiene un botón “Etiqueta de dirección” (y uno en cada carta). Abre la etiqueta a tamaño real: elija la etiqueta de dirección DYMO, una más grande, una Zebra de 4 × 2 o un sobre #10, y luego Imprimir. “Our return address” imprime la dirección de Sol de la misma forma; el sobre imprime las dos. En la ventana de impresión elija la impresora de etiquetas, el mismo tamaño de papel, sin márgenes y al 100%.',
    },
  },
  {
    id: '2026-12-17-sol-logo',
    date: '2026-12-17',
    href: '/admin/contact',
    en: {
      title: 'Sol’s own logo on Admin > Contact',
      body: 'Admin > Contact now has a Logo box: upload Sol Jewelry Suite’s logo (PNG or JPG, up to 1 MB). It prints at the top of every letter from the CRM, beside the company name and contact details. With no logo the letter prints the app icon.',
    },
    es: {
      title: 'El logo de Sol en Admin > Contacto',
      body: 'Admin > Contacto tiene ahora un cuadro de Logo: suba el logo de Sol Jewelry Suite (PNG o JPG, hasta 1 MB). Se imprime arriba en cada carta del CRM, junto al nombre de la compañía y los datos de contacto. Sin logo, la carta imprime el ícono de la aplicación.',
    },
  },
  {
    id: '2026-12-17-self-cancel',
    date: '2026-12-17',
    href: '/admin/billing',
    en: {
      title: 'Stores can cancel their own subscription',
      body: 'A store owner’s Billing page now has “Cancel subscription”. It ends the subscription at the end of the period already paid (no refund, no new charge); the owner can take it back until that day. You get an email with the store and the reason they gave. A subscription you set by hand (not on Stripe) still has to be ended by you.',
    },
    es: {
      title: 'Las tiendas pueden cancelar su propia suscripción',
      body: 'La página de Facturación del dueño tiene ahora “Cancelar suscripción”. Termina la suscripción al final del período ya pagado (sin reembolso ni cobro nuevo); el dueño puede deshacerlo hasta ese día. Usted recibe un correo con la tienda y el motivo que dieron. Una suscripción que usted puso a mano (fuera de Stripe) todavía debe terminarla usted.',
    },
  },
  {
    id: '2026-12-17-crm-letters',
    date: '2026-12-17',
    href: '/admin/crm',
    en: {
      title: 'CRM: letters to print and mail',
      body: 'A prospect’s page now has a Letters card. Start a letter from a template (First letter, Follow-up, Promotion, in English and Spanish), have the AI write a draft from Sol’s real plans and prices, or type it yourself. You always read and edit it before saving. Print adds our letterhead (from Admin > Contact), the date and the prospect’s address; “Mark as mailed” logs a Mailer on the timeline and moves a New lead to Contacted. A printed letter is kept as it was mailed. Reusable letters are under Letter templates. A prospect marked “Do not contact”, or with no full mailing address, gets no letter.',
    },
    es: {
      title: 'CRM: cartas para imprimir y enviar',
      body: 'La página de un prospecto tiene ahora una tarjeta de Cartas. Empiece una carta con una plantilla (Primera carta, Seguimiento, Promoción, en inglés y español), pida a la IA un borrador con los planes y precios reales de Sol, o escríbala usted. Siempre la lee y la edita antes de guardar. Imprimir agrega nuestro membrete (de Admin > Contacto), la fecha y la dirección del prospecto; “Marcar como enviada” registra un Correo postal en la cronología y pasa un prospecto Nuevo a Contactado. Una carta impresa se conserva como se envió. Las cartas reutilizables están en Plantillas de cartas. Un prospecto marcado “No contactar”, o sin dirección postal completa, no recibe carta.',
    },
  },
  {
    id: '2026-12-17-plan-store-types',
    date: '2026-12-17',
    href: '/admin/store-types',
    en: {
      title: 'A store type for each plan',
      body: 'Each of the six plans now has its own store type (Starter, Pawn, Jewelry, Jewelry Suite, Jewelry + Pawn Suite, Chain). Edit a type’s side menu and Settings cards once, and every store on that plan shows it. A store set to “Follow its plan” (Admin > Tenants > the store > Modules) changes type by itself when its plan changes; a type picked by hand stays. On a store type’s page, the boxes under “Sol plans that use this type” say which plans use it. The new types start with the full menu: untick what each plan should not see.',
    },
    es: {
      title: 'Un tipo de tienda para cada plan',
      body: 'Cada uno de los seis planes tiene ahora su propio tipo de tienda (Starter, Pawn, Jewelry, Jewelry Suite, Jewelry + Pawn Suite, Chain). Edite una vez el menú lateral y las tarjetas de Ajustes de un tipo, y todas las tiendas de ese plan lo muestran. Una tienda con “Seguir su plan” (Admin > Inquilinos > la tienda > Módulos) cambia de tipo sola cuando cambia su plan; un tipo elegido a mano se mantiene. En la página de un tipo, las casillas de “Planes de Sol que usan este tipo” indican qué planes lo usan. Los tipos nuevos empiezan con el menú completo: desmarque lo que cada plan no debe ver.',
    },
  },
  {
    id: '2026-12-17-website-review-check',
    date: '2026-12-17',
    href: '/admin/billing',
    en: {
      title: 'Promotion: the website review checks itself',
      body: 'Once the Reviews API key from Tocoloro is saved on Vercel (SOL_REVIEWS_API_KEY), each promotion store sees its own review link on its Billing page and in the reminder email, and Sol ticks “Website review” by itself when the store submits one, whatever the rating. Admin > Billing says whether the check is set up. Until then, and for Capterra always, tick the review by hand.',
    },
    es: {
      title: 'Promoción: la reseña del sitio web se verifica sola',
      body: 'Cuando la clave de la API de reseñas de Tocoloro esté guardada en Vercel (SOL_REVIEWS_API_KEY), cada tienda en promoción verá su propio enlace de reseña en su página de Facturación y en el correo recordatorio, y Sol marcará “Reseña del sitio web” por sí solo cuando la tienda envíe una, sea cual sea la calificación. Admin > Facturación indica si la verificación está configurada. Hasta entonces, y siempre para Capterra, marque la reseña a mano.',
    },
  },
  {
    id: '2026-12-17-plan-users',
    date: '2026-12-17',
    href: '/admin/billing/websites',
    en: {
      title: 'Plan users are counted, and extra users can be billed',
      body: 'Each plan’s user count is now enforced (Starter 1; Pawn, Jewelry and the Suites 6; Chain 20 across its stores). The phone locked to repair quick intake, portal customers, deactivated members and Sol’s superadmin never count; complimentary stores have no limit. Set the “Extra user” price on Add-ons billing (this page was called Websites billing): with a price, a user above the plan goes on the store’s next bill; with no price, the plan’s number is a hard limit. Nobody already on a team is switched off. A store with no subscription counts as Starter (1 user), so set its plan when you create it.',
    },
    es: {
      title: 'Se cuentan los usuarios del plan y se pueden cobrar usuarios extra',
      body: 'Ahora se aplica el número de usuarios de cada plan (Starter 1; Pawn, Jewelry y las Suites 6; Chain 20 entre sus tiendas). El teléfono limitado a la entrada rápida de reparaciones, los clientes del portal, los miembros desactivados y el superadministrador de Sol nunca cuentan; las tiendas de cortesía no tienen límite. Ponga el precio de “Usuario extra” en Cobro de complementos (esta página se llamaba Cobro de sitios web): con precio, un usuario por encima del plan entra en la próxima factura de la tienda; sin precio, el número del plan es un límite fijo. Nadie que ya esté en un equipo queda desactivado. Una tienda sin suscripción cuenta como Starter (1 usuario), así que asigne su plan al crearla.',
    },
  },
]
