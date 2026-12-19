/**
 * "What's new" on Help & updates (Eddy, 2026-12-10). Pure — the browser may
 * import it.
 *
 * ONE ENTRY PER CHANGE THE SHOP WILL NOTICE, newest FIRST, written for the
 * people at the counter (what they can do now and where), never for a
 * programmer: no table names, no patch numbers. English AND Spanish, both
 * required (whats-new.test.ts fails without). `id` is unique and never
 * changes — profiles.whats_new_seen stores the newest id a person has seen,
 * and the side menu shows a dot on Help & updates while there is a newer one.
 *
 * Add an entry in the SAME change as the feature it describes.
 *
 * ONLY what helps the people who work in the store (Eddy, 2026-12-17). NOT
 * here: Sol's own billing and plan rules (user limits, add-on prices,
 * promotions), and anything done in the Admin console — those go in
 * ADMIN_UPDATES (src/lib/admin/admin-updates.ts, Admin > Admin updates).
 */

export type WhatsNewEntry = {
  /** 'YYYY-MM-DD-short-name', unique, never edited. */
  id: string
  /** The day it went live, YYYY-MM-DD. */
  date: string
  /**
   * Only on an admin update pushed to stores (store-updates.ts): the day it
   * sorts by, when that is not `date`.
   */
  sort?: string
  en: { title: string; body: string }
  es: { title: string; body: string }
}

export const WHATS_NEW: ReadonlyArray<WhatsNewEntry> = [
  {
    id: '2026-12-19-shipping-labels',
    date: '2026-12-19',
    en: {
      title: 'Shipping labels at the counter',
      body: 'Stores with shipping labels switched on can buy a USPS or UPS label for a customer: POS → Shipping labels → New label. Pick the customer, check the address, type the weight, press Get prices, pick one and Buy label. Print it, then Ring up to charge the customer the carrier’s price plus the store’s markup — never any tax. The list follows each package until it is delivered, and a manager can void a label that was never used. Managers set the markup, saved boxes and ship-from address in Settings → Shipping labels.',
    },
    es: {
      title: 'Etiquetas de envío en el mostrador',
      body: 'Las tiendas con etiquetas de envío activadas pueden comprar una etiqueta de USPS o UPS para un cliente: Punto de venta → Etiquetas de envío → Nueva etiqueta. Elija el cliente, revise la dirección, escriba el peso, pulse Ver precios, elija uno y Comprar etiqueta. Imprímala y luego Cobrar para cobrarle al cliente el precio del transportista más el recargo de la tienda, nunca con impuesto. La lista sigue cada paquete hasta que se entrega, y un gerente puede anular una etiqueta que nunca se usó. Los gerentes fijan el recargo, las cajas guardadas y la dirección de origen en Configuración → Etiquetas de envío.',
    },
  },
  {
    id: '2026-12-19-assistant-reads-screen',
    date: '2026-12-19',
    en: {
      title: 'Stuck on a page? Ask the assistant why',
      body: 'When a page will not save or a button stays grey, stay on that page, press Ask and ask “Why can’t I save this?”. The assistant now looks at your screen — the fields, the greyed-out buttons, the messages — and tells you what is missing, such as a customer that was not picked. It does not read passwords, ID numbers or card numbers. If it cannot find the cause, it sends the problem to Sol Jewelry Suite for you with what was on your screen and gives you the report’s number. Also new: New repair ticket now says next to the grey button exactly what is still missing.',
    },
    es: {
      title: '¿Atascado en una página? Pregúntele al asistente por qué',
      body: 'Cuando una página no se deja guardar o un botón sigue gris, quédese en esa página, pulse Preguntar y pregunte “¿Por qué no puedo guardar esto?”. El asistente ahora mira su pantalla (los campos, los botones grises, los mensajes) y le dice qué falta, por ejemplo un cliente que no se eligió. No lee contraseñas, números de identificación ni de tarjetas. Si no encuentra la causa, envía el problema a Sol Jewelry Suite por usted, con lo que había en su pantalla, y le da el número del reporte. También nuevo: la pantalla Nueva reparación ahora dice junto al botón gris exactamente qué falta.',
    },
  },
  {
    id: '2026-12-19-instagram-posts',
    date: '2026-12-19',
    en: {
      title: 'Post pieces to your Instagram',
      body: 'Connect the store’s Instagram account once (Settings → Instagram, the owner), then post any piece that is for sale from its inventory page: one photo is a post, several are a carousel, and the caption comes from your own template. Inventory → Instagram posts shows what is waiting, posted or failed, and lets a manager approve posts or turn on automatic posting of new pieces. Sol turns this on store by store — ask Sol.',
    },
    es: {
      title: 'Publique piezas en su Instagram',
      body: 'Conecte la cuenta de Instagram de la tienda una vez (Configuración → Instagram, el dueño) y publique cualquier pieza en venta desde su página de inventario: una foto es una publicación, varias son un carrusel, y el texto sale de su propia plantilla. Inventario → Publicaciones de Instagram muestra lo que espera, lo publicado y lo que falló, y deja que un gerente apruebe o active la publicación automática de piezas nuevas. Sol lo activa tienda por tienda: pregunte a Sol.',
    },
  },
  {
    id: '2026-12-19-repair-at-workshops-tab',
    date: '2026-12-19',
    en: {
      title: 'Repair list: At workshops tab',
      body: 'The Repair list now has two tabs: Tickets and At workshops. At workshops shows every envelope out at a workshop, with late ones in red, and Send several opens there as a popup.',
    },
    es: {
      title: 'Lista de reparaciones: pestaña En talleres',
      body: 'La lista de Reparaciones ahora tiene dos pestañas: Órdenes y En talleres. En talleres muestra cada sobre que está en un taller, con los atrasados en rojo, y Enviar varias se abre ahí como una ventana.',
    },
  },
  {
    id: '2026-12-19-repair-partner-stores',
    date: '2026-12-19',
    en: {
      title: 'Send repairs to another Sol store',
      body: 'Sol can connect your store with another Sol store that does repairs. Send a piece to it like to any workshop: the job opens in their Sol by itself (never with your customer\'s name), you see how far along it is, you approve their quote, and when it comes back both bills are written for the same price. The store doing the work sees the jobs under Repair → Partner jobs, ships them back with one button, and keeps what it is owed under Accounting → Receivables.',
    },
    es: {
      title: 'Envíe reparaciones a otra tienda Sol',
      body: 'Sol puede conectar su tienda con otra tienda Sol que hace reparaciones. Envíele una pieza como a cualquier taller: el trabajo se abre solo en su Sol (nunca con el nombre de su cliente), usted ve cómo va, aprueba su presupuesto y, cuando vuelve, se escriben las dos facturas por el mismo precio. La tienda que hace el trabajo ve los trabajos en Reparación → Trabajos de socios, los devuelve con un botón y lleva lo que le deben en Contabilidad → Por cobrar.',
    },
  },
  {
    id: '2026-12-19-repair-bags',
    date: '2026-12-19',
    en: {
      title: 'Send several repairs in one bag',
      body: 'Repair → Workshops → Send several: pick the workshop, tick the pieces of several tickets, weigh each one, and print one list for the bag. When the bag comes back, open it, scan a ticket or envelope number and receive each piece.',
    },
    es: {
      title: 'Envíe varias reparaciones en una bolsa',
      body: 'Reparación → Talleres → Enviar varias: escoja el taller, marque las piezas de varias órdenes, pese cada una e imprima una sola lista para la bolsa. Cuando la bolsa regrese, ábrala, escanee un número de orden o de sobre y reciba cada pieza.',
    },
  },
  {
    id: '2026-12-19-payables',
    date: '2026-12-19',
    en: {
      title: 'Accounting → Payables',
      body: 'A new Accounting menu with Payables: every bill the store owes in one place — vendor deliveries, memo pieces that sold and outside workshops — with what is overdue and due in the next 7 days, by vendor. Press Pay to pay a vendor.',
    },
    es: {
      title: 'Contabilidad → Por pagar',
      body: 'Un nuevo menú de Contabilidad con Por pagar: todas las facturas que debe la tienda en un solo lugar — entregas de proveedores, piezas a memo que se vendieron y talleres externos — con lo vencido y lo que vence en los próximos 7 días, por proveedor. Pulse Pagar para pagarle a un proveedor.',
    },
  },
  {
    id: '2026-12-19-memo-undo',
    date: '2026-12-19',
    en: {
      title: 'Undo on Memo stock',
      body: 'Pressed Return to vendor, We bought it or Change by mistake? Press Undo on the bar that appears. Later, Recently closed on Memo stock lists what was returned, bought or taken off memo in the last 30 days, each with Undo, and a changed piece has Undo last change.',
    },
    es: {
      title: 'Deshacer en Mercancía a memo',
      body: '¿Pulsó Devolver al proveedor, La compramos o Cambiar por error? Pulse Deshacer en la barra que aparece. Después, Cerradas hace poco en Mercancía a memo muestra lo devuelto, comprado o sacado de memo en los últimos 30 días, cada una con Deshacer, y una pieza cambiada tiene Deshacer el último cambio.',
    },
  },
  {
    id: '2026-12-19-repair-send-out',
    date: '2026-12-19',
    en: {
      title: 'Send repairs to an outside workshop',
      body: 'No bench, or a job you don’t do? On the repair ticket press Send to a workshop: weigh the piece, take a photo and print the slip (no customer name on it). When it comes back, weigh it again and accept it — the workshop’s price becomes its bill under Receiving and a cost on the ticket. Repair → Workshops lists your workshops and everything that is out, late ones in red.',
    },
    es: {
      title: 'Envíe reparaciones a un taller externo',
      body: '¿No tiene banco de trabajo, o es un trabajo que no hace? En la orden de reparación pulse Enviar a un taller: pese la pieza, tómele una foto e imprima la hoja (sin el nombre del cliente). Cuando regrese, pésela otra vez y acéptela — el precio del taller se vuelve su factura en Recepción y un costo de la orden. Reparación → Talleres muestra sus talleres y todo lo que está fuera, las atrasadas en rojo.',
    },
  },
  {
    id: '2026-12-19-repair-phone-qr',
    date: '2026-12-19',
    en: {
      title: 'QR code for repair quick intake',
      body: 'The dashboard now shows a QR code: scan it with the phone to open Repair quick intake right away. Buttons under the code will pick other pages as we add them; Hide puts it away.',
    },
    es: {
      title: 'Código QR para la recepción rápida de reparación',
      body: 'El tablero ahora muestra un código QR: escanéelo con el teléfono para abrir la recepción rápida de reparación al instante. Los botones debajo del código escogerán otras páginas cuando las agreguemos; Ocultar lo guarda.',
    },
  },
  {
    id: '2026-12-19-memo-search',
    date: '2026-12-19',
    en: {
      title: 'Search on Memo stock',
      body: 'Inventory → Memo stock now has a Search box: type a SKU, part of the description, the vendor or a note to find a memo piece fast. It works together with the vendor filter.',
    },
    es: {
      title: 'Búsqueda en Mercancía a memo',
      body: 'Inventario → Mercancía a memo ahora tiene una caja de Buscar: escriba un SKU, parte de la descripción, el proveedor o una nota para encontrar rápido una pieza a memo. Funciona junto con el filtro de proveedor.',
    },
  },
  {
    id: '2026-12-19-time-clock',
    date: '2026-12-19',
    en: {
      title: 'Time clock',
      body: 'Clock in and out with your counter PIN from the clock button at the top of Sol. Hours shows each week by person with overtime past 40 hours; managers fix a missed or wrong punch with a reason. Export the week’s hours together with commissions.',
    },
    es: {
      title: 'Reloj de entrada',
      body: 'Marque entrada y salida con su PIN de mostrador desde el botón del reloj arriba en Sol. Horas muestra cada semana por persona con horas extra después de 40; los gerentes corrigen una marca olvidada o equivocada con una razón. Exporte las horas de la semana junto con las comisiones.',
    },
  },
  {
    id: '2026-12-19-commissions',
    date: '2026-12-19',
    en: {
      title: 'Commissions',
      body: 'Set a percent per person and, if you want, by category in Settings → Commissions. Sol figures each person’s commission on what they ring (after discounts, before tax), on layaways when paid off and on repairs when picked up, and takes it back when a sale is voided or returned. Reports → Commissions shows it by person.',
    },
    es: {
      title: 'Comisiones',
      body: 'Fije un porcentaje por persona y, si quiere, por categoría en Configuración → Comisiones. Sol calcula la comisión de cada persona en lo que cobra (después de descuentos, antes de impuesto), en los apartados al terminar de pagarse y en las reparaciones al recogerse, y la quita cuando una venta se anula o se devuelve. Reportes → Comisiones la muestra por persona.',
    },
  },
  {
    id: '2026-12-19-memo-receiving',
    date: '2026-12-19',
    en: {
      title: 'Receive a delivery on memo',
      body: 'On Receiving, tick “Received on memo”: the delivery owes nothing now and every piece goes on memo at its cost, billed only when it sells. Memo pieces carry a Memo tag on the inventory list, and the Memo filter shows only them.',
    },
    es: {
      title: 'Reciba una entrega a memo',
      body: 'En Recepción, marque “Recibida a memo”: la entrega no debe nada ahora y cada pieza queda a memo a su costo, facturada solo cuando se vende. Las piezas a memo llevan la etiqueta Memo en la lista de inventario, y el filtro Memo muestra solo esas.',
    },
  },
  {
    id: '2026-12-19-sales-crm-calendar',
    date: '2026-12-19',
    en: {
      title: 'Sales CRM calendar: appointments with customers',
      body: 'Sales CRM → Calendar shows your appointments and follow-ups by day, week or month. Book one from the calendar or from the customer’s Sales CRM page; mark it done, no-show or cancelled. Managers can see everyone’s calendar. The day before, Sol reminds the customer by text (only if they said yes to texts) or email, in their language.',
    },
    es: {
      title: 'Calendario del CRM de ventas: citas con clientes',
      body: 'CRM de ventas → Calendario muestra sus citas y seguimientos por día, semana o mes. Agende una desde el calendario o desde la página del CRM de ventas del cliente; márquela hecha, no vino o cancelada. Los gerentes pueden ver el calendario de todos. El día antes, Sol le recuerda al cliente por texto (solo si dijo que sí a los textos) o por correo, en su idioma.',
    },
  },
  {
    id: '2026-12-19-memo-report',
    date: '2026-12-19',
    en: {
      title: 'Memo report',
      body: 'Reports → Memo Stock shows each vendor’s pieces on memo now, what was put on memo, sold, bought or returned in the dates you pick (with what each sold for and your margin), and what is still owed on memo bills. Export it as PDF or CSV.',
    },
    es: {
      title: 'Reporte de memo',
      body: 'Reportes → Mercancía a Memo muestra las piezas de cada proveedor a memo ahora, lo que se puso a memo, se vendió, se compró o se devolvió en las fechas que escoja (con lo que se vendió cada una y su margen), y lo que aún se debe en facturas de memo. Expórtelo en PDF o CSV.',
    },
  },
  {
    id: '2026-12-19-memo-stock',
    date: '2026-12-19',
    en: {
      title: 'Memo stock: a vendor’s pieces on your floor, billed only when they sell',
      body: 'Inventory → Memo stock keeps the pieces a vendor left on memo apart from the store’s own. Put a vendor’s pieces on memo all at once by the supplier name on them, or one piece from its page, with a return-by date. When a memo piece sells, Sol writes the vendor’s bill under Receiving by itself, due on the vendor’s terms from the sale day. Pieces past their return-by date show in red and on the inventory list; press Return to vendor when one goes back.',
    },
    es: {
      title: 'Mercancía a memo: las piezas de un proveedor en su tienda, facturadas solo cuando se venden',
      body: 'Inventario → Mercancía a memo separa las piezas que un proveedor dejó a memo de las propias de la tienda. Ponga a memo todas las piezas de un proveedor a la vez por el nombre de proveedor que tienen, o una pieza desde su página, con una fecha de devolución. Cuando una pieza a memo se vende, Sol escribe solo la factura del proveedor en Recepción, con vencimiento según los términos del proveedor desde el día de la venta. Las piezas pasadas de su fecha de devolución salen en rojo y en la lista de inventario; presione Devolver al proveedor cuando una regrese.',
    },
  },
  {
    id: '2026-12-19-caller-pop-open-items',
    date: '2026-12-19',
    en: {
      title: 'Incoming call: the caller’s open pawns and layaways',
      body: 'When a call rings in the RingCentral phone, the card that names the customer now also lists their open pawn tickets (amount and due date, past due in red) and their open layaways (balance left). Press one to open it before you even say hello.',
    },
    es: {
      title: 'Llamada entrante: los empeños y apartados abiertos de quien llama',
      body: 'Cuando suena una llamada en el teléfono de RingCentral, la tarjeta que nombra al cliente ahora también muestra sus empeños abiertos (monto y vencimiento, vencidos en rojo) y sus apartados abiertos (saldo pendiente). Toque uno para abrirlo antes de contestar.',
    },
  },
  {
    id: '2026-12-19-ringcentral-phone',
    date: '2026-12-19',
    en: {
      title: 'RingCentral in Sol: answer calls, see who is calling, call with one click',
      body: 'Stores that use RingCentral can connect it on Settings → Phone system. Then the phone button at the top of Sol opens your RingCentral phone, the customer’s name comes up while a call rings, the phone icon next to a customer’s number calls them, and every call is listed under Messaging → Calls. Ask Sol to turn it on for your store.',
    },
    es: {
      title: 'RingCentral en Sol: conteste llamadas, vea quién llama, llame con un clic',
      body: 'Las tiendas que usan RingCentral pueden conectarlo en Configuración → Sistema telefónico. Entonces el botón del teléfono arriba en Sol abre su teléfono de RingCentral, el nombre del cliente aparece mientras suena una llamada, el icono del teléfono junto al número de un cliente lo llama, y cada llamada aparece en Mensajería → Llamadas. Pídale a Sol que lo encienda para su tienda.',
    },
  },
  {
    id: '2026-12-19-phone-agent-settings',
    date: '2026-12-19',
    en: {
      title: 'Settings → Phone agent: decide what your AI phone says',
      body: 'Owners of stores with AI phone answering can now set the greeting, the languages, when the team calls back, what it may say about prices, which lookups it uses, what callers should bring, and anything it must never say. The script shows as you type, and Save puts it on the phone for the next call.',
    },
    es: {
      title: 'Configuración → Agente telefónico: decida lo que dice su teléfono con IA',
      body: 'Los dueños de tiendas con contestador con IA ahora pueden fijar el saludo, los idiomas, cuándo devuelven la llamada, lo que puede decir sobre precios, qué consultas usa, qué deben traer los clientes y lo que nunca debe decir. El guion aparece mientras escribe, y Guardar lo pone en el teléfono para la próxima llamada.',
    },
  },
  {
    id: '2026-12-19-ai-phone-layaways',
    date: '2026-12-19',
    en: {
      title: 'The AI phone gives layaway balances and knows a customer’s own phone',
      body: 'A caller who gives a layaway number hears the balance — only while the layaway is open; otherwise the AI asks for the right number or the full name on the layaway. A customer calling from the phone on their record can ask about “my repair” or “my layaway” without a number and hear what they have open. Pawn tickets are never discussed on the phone.',
    },
    es: {
      title: 'La IA del teléfono da saldos de layaway y reconoce el teléfono del cliente',
      body: 'Quien da un número de layaway oye el saldo — solo si el layaway está abierto; si no, la IA pide el número correcto o el nombre completo del layaway. Un cliente que llama desde el teléfono de su ficha puede preguntar por “mi reparación” o “mi layaway” sin número y oír lo que tiene abierto. Los tickets de empeño nunca se comentan por teléfono.',
    },
  },
  {
    id: '2026-12-19-ai-phone-repair-status',
    date: '2026-12-19',
    en: {
      title: 'The AI phone answers “is my repair ready?”',
      body: 'A caller who gives a repair ticket number or envelope number now hears right away whether it is ready, still being worked on, or already picked up — checked live in Sol, so a job you finish shows as ready on the next call. When the call comes from the phone number on the customer’s record, the AI also tells them what the item is and the balance due. Anyone else hears only the status.',
    },
    es: {
      title: 'La IA del teléfono responde “¿está lista mi reparación?”',
      body: 'Quien da un número de ticket de reparación o de sobre oye al momento si está lista, si todavía se está trabajando o si ya la recogieron — consultado en vivo en Sol, así que un trabajo que terminan sale como listo en la próxima llamada. Si la llamada viene del teléfono que está en la ficha del cliente, la IA también le dice cuál es la pieza y el saldo pendiente. Cualquier otra persona solo oye el estado.',
    },
  },
  {
    id: '2026-12-19-ai-phone-answering',
    date: '2026-12-19',
    en: {
      title: 'AI phone answering: Messaging → Calls',
      body: 'Stores with AI phone answering have an AI agent that answers calls in English or Spanish, screens spam and takes messages. Every call shows on Messaging → Calls with who called, the message and the whole conversation; mark a message handled once you call back. Ask Sol to set it up for your store.',
    },
    es: {
      title: 'Contestador telefónico con IA: Mensajes → Llamadas',
      body: 'Las tiendas con contestador con IA tienen un agente que contesta las llamadas en inglés o español, filtra el spam y toma mensajes. Cada llamada aparece en Mensajes → Llamadas con quién llamó, el mensaje y toda la conversación; marque un mensaje como atendido cuando devuelva la llamada. Pídale a Sol que lo prepare para su tienda.',
    },
  },
  {
    id: '2026-12-19-whatsapp-permission',
    date: '2026-12-19',
    en: {
      title: 'WhatsApp has its own menu link and permission',
      body: 'Messaging → WhatsApp opens the inbox on its WhatsApp tab. Under Settings → Roles, a new Messaging section holds who may answer texts, who may answer on WhatsApp, who sends campaigns and who buys text credit — and each role can show or hide the WhatsApp link. Someone without WhatsApp sees only texts.',
    },
    es: {
      title: 'WhatsApp tiene su propio enlace y permiso',
      body: 'Mensajes → WhatsApp abre la bandeja en la pestaña de WhatsApp. En Configuración → Roles, una nueva sección de Mensajes reúne quién puede responder textos, quién puede responder por WhatsApp, quién envía campañas y quién compra crédito de textos — y cada rol puede mostrar u ocultar el enlace de WhatsApp. Quien no tenga WhatsApp ve solo los textos.',
    },
  },
  {
    id: '2026-12-19-campaign-templates',
    date: '2026-12-19',
    en: {
      title: 'Campaign templates, and see who will get a campaign',
      body: 'Messaging → Campaigns → Templates keeps the words you send again and again, and has ready-made ones (holiday sale, Valentine’s Day, we buy gold…). Start a new campaign from a template, or save a campaign’s words as one. Before sending, the campaign now lists each customer who will get it, and Leave out takes one person off — handy to send a first test to just yourself.',
    },
    es: {
      title: 'Plantillas de campañas, y ver quién recibirá una campaña',
      body: 'Mensajes → Campañas → Plantillas guarda las palabras que envía una y otra vez, y trae plantillas listas (venta de fiestas, San Valentín, compramos oro…). Empiece una campaña nueva con una plantilla, o guarde las palabras de una campaña como plantilla. Antes de enviar, la campaña ahora muestra cada cliente que la va a recibir, y Dejar fuera quita a una persona — útil para enviarse primero una prueba solo a usted.',
    },
  },
  {
    id: '2026-12-19-text-campaigns',
    date: '2026-12-19',
    en: {
      title: 'Text campaigns: one text to many customers',
      body: 'Messaging → Campaigns sends one text to many customers at once — a sale, new arrivals, holiday hours — only to customers who said yes to texts and to marketing. Write it in English (and Spanish if you like), pick who gets it, see the cost, and start. Texts are paid from the store’s text credit (Settings → Text credit, buy it by card) and go out only during the day. The Text inbox is now Messaging → Inbox.',
    },
    es: {
      title: 'Campañas de textos: un texto a muchos clientes',
      body: 'Mensajes → Campañas envía un texto a muchos clientes a la vez — una venta, piezas nuevas, el horario de un feriado — solo a los clientes que aceptaron textos y promociones. Escríbalo en inglés (y en español si quiere), elija quién lo recibe, vea el costo y empiece. Los textos se pagan con el crédito de textos de la tienda (Configuración → Crédito de textos, se compra con tarjeta) y solo salen de día. La Bandeja de mensajes ahora está en Mensajes → Bandeja de entrada.',
    },
  },
  {
    id: '2026-12-19-whatsapp-tab-profile',
    date: '2026-12-19',
    en: {
      title: 'A WhatsApp tab in Messages, and the store’s WhatsApp business profile',
      body: 'Messages now has All, Texts and WhatsApp tabs: WhatsApp shows only the WhatsApp side of each conversation, and an answer typed there goes on WhatsApp. The owner can also fill in what customers see on the store’s WhatsApp chat — about, description, address, email and website — from Settings → Communications → WhatsApp.',
    },
    es: {
      title: 'Una pestaña de WhatsApp en Mensajes, y el perfil de empresa de WhatsApp de la tienda',
      body: 'Mensajes ahora tiene las pestañas Todos, Textos y WhatsApp: WhatsApp muestra solo la parte de WhatsApp de cada conversación, y una respuesta escrita allí sale por WhatsApp. El dueño también puede completar lo que los clientes ven en el chat de WhatsApp de la tienda — info, descripción, dirección, correo y sitio web — en Configuración → Comunicaciones → WhatsApp.',
    },
  },
  {
    id: '2026-12-19-floor-plan-fill-tray',
    date: '2026-12-19',
    en: {
      title: 'Fill a tray by reading its pieces, and find any piece on the floor plan',
      body: 'On Floor plan, click a tray and press Fill this tray, then read the RFID tags (or scan the barcodes) of the pieces you put in it — each one moves into that tray at once, no item pages to open. And Find a piece, above the drawing, lights up the tray a piece belongs in.',
    },
    es: {
      title: 'Llene una bandeja leyendo sus piezas, y encuentre cualquier pieza en el plano',
      body: 'En Plano del local, haga clic en una bandeja y pulse Llenar esta bandeja, luego lea las etiquetas RFID (o escanee los códigos de barras) de las piezas que pone en ella — cada una pasa a esa bandeja al instante, sin abrir la página de cada artículo. Y Buscar una pieza, encima del dibujo, ilumina la bandeja donde va una pieza.',
    },
  },
  {
    id: '2026-12-19-floor-plan-count-tray',
    date: '2026-12-19',
    en: {
      title: 'Count a tray right from the floor plan',
      body: 'On Floor plan, click a tray and press Count this tray: the count opens with that tray’s pieces expected. The tray shows its last count, and “Last count” colors every tray — counted with nothing off, had differences, not counted lately, or never counted. Pieces whose shelf name is not on the plan are listed below the drawing, with Move to tray.',
    },
    es: {
      title: 'Cuente una bandeja desde el plano del local',
      body: 'En Plano del local, haga clic en una bandeja y pulse Contar esta bandeja: el conteo se abre esperando las piezas de esa bandeja. La bandeja muestra su último conteo, y “Último conteo” colorea cada bandeja — contada sin diferencias, con diferencias, sin contar últimamente o nunca contada. Las piezas cuyo estante no está en el plano aparecen debajo del dibujo, con Mover a la bandeja.',
    },
  },
  {
    id: '2026-12-19-floor-plan',
    date: '2026-12-19',
    en: {
      title: 'A floor plan of the store: every case, every tray',
      body: 'Inventory → Floor plan shows a drawing of the store with its showcases, wall cases and vault, and how many pieces each tray holds. Click a tray to see its pieces. A manager draws it (Edit: add cases, drag them into place, name the trays). Once it is drawn, Shelf / tray on a piece is a list of the trays, and the piece’s page links to its spot on the drawing.',
    },
    es: {
      title: 'Un plano del local: cada vitrina, cada bandeja',
      body: 'Inventario → Plano del local muestra un dibujo de la tienda con sus vitrinas, vitrinas de pared y bóveda, y cuántas piezas tiene cada bandeja. Haga clic en una bandeja para ver sus piezas. Un gerente lo dibuja (Editar: agregue vitrinas, arrástrelas a su lugar, nombre las bandejas). Una vez dibujado, Estante / bandeja en una pieza es una lista de las bandejas, y la página de la pieza lleva a su lugar en el dibujo.',
    },
  },
  {
    id: '2026-12-19-pawn-amount-to-date',
    date: '2026-12-19',
    en: {
      title: 'Type what the customer pays, and see the new due date',
      body: 'On Record payment and Pay several tickets, choose “Another date…” and type the amount instead of moving the calendar: the due date moves to the latest day that amount pays, and the amount is rounded down to whole days so no cents are taken for nothing.',
    },
    es: {
      title: 'Escriba lo que paga el cliente y vea la nueva fecha de vencimiento',
      body: 'En Registrar pago y Pagar varios boletos, elija “Otra fecha…” y escriba la cantidad en vez de mover el calendario: la fecha de vencimiento pasa al último día que esa cantidad paga, y la cantidad se redondea a días completos para no cobrar centavos de más.',
    },
  },
  {
    id: '2026-12-19-whatsapp',
    date: '2026-12-19',
    en: {
      title: 'Reminders on WhatsApp, and WhatsApp messages in the Text inbox',
      body: 'The owner can connect the store’s own WhatsApp number under Settings > Communications. Pawn ticket reminders, repair ready notices, layaway reminders and online orders ready for pickup then go out on WhatsApp to customers who said yes to texts — and as a text when WhatsApp cannot reach them. Customers’ WhatsApp messages arrive in the Text inbox, and for 24 hours after they write, your answer goes back on WhatsApp.',
    },
    es: {
      title: 'Recordatorios por WhatsApp, y mensajes de WhatsApp en la Bandeja de textos',
      body: 'El dueño puede conectar el número de WhatsApp de la tienda en Ajustes > Comunicaciones. Los recordatorios de boletos de empeño, los avisos de reparación lista, los recordatorios de apartados y los pedidos en línea listos para recoger salen entonces por WhatsApp a los clientes que aceptaron textos — y como texto cuando WhatsApp no les llega. Los mensajes de WhatsApp de los clientes llegan a la Bandeja de textos, y durante 24 horas después de que escriben, su respuesta sale por WhatsApp.',
    },
  },
  {
    id: '2026-12-19-firearm-buyer-check-in',
    date: '2026-12-19',
    en: {
      title: 'Firearm buyers can enter their details before they come in',
      body: 'For stores with firearms: a customer’s page now has a Firearm buyer check-in box. Email the customer a link, or show a code they scan with their own phone at the counter, and they type their own details (name, address, date and place of birth, height, weight and a few more). You see them on the customer’s page and clear them when you are done. This is not the Form 4473: the customer still completes and signs the federal form in the store, and the link asks none of its yes / no questions.',
    },
    es: {
      title: 'Los compradores de armas pueden escribir sus datos antes de venir',
      body: 'Para tiendas con armas de fuego: la página de un cliente tiene ahora un cuadro de Registro previo del comprador de arma. Envíe al cliente un enlace por correo, o muestre un código que escanea con su propio teléfono en el mostrador, y el cliente escribe sus propios datos (nombre, dirección, fecha y lugar de nacimiento, estatura, peso y algunos más). Usted los ve en la página del cliente y los borra cuando termina. Esto no es el Form 4473: el cliente todavía completa y firma el formulario federal en la tienda, y el enlace no hace ninguna de sus preguntas de sí / no.',
    },
  },
  {
    id: '2026-12-19-text-inbox',
    date: '2026-12-19',
    en: {
      title: 'Customers can text you back: the Text inbox',
      body: 'When a customer answers one of the store’s texts, it now lands in the new Text inbox on the side menu, where anyone with access can read it and answer. Reminders the store sent show in the same conversation. A dot on the menu means there are texts nobody has read. You can answer a customer who said yes to texts at any time, and anyone else for 7 days after they write; a customer who texts STOP is marked “no texts” by itself. The owner turns it on once under Settings > Communications > Two-way texting.',
    },
    es: {
      title: 'Los clientes pueden responderle: la Bandeja de mensajes',
      body: 'Cuando un cliente responde a un mensaje de texto de la tienda, ahora llega a la nueva Bandeja de mensajes en el menú lateral, donde cualquiera con acceso puede leerlo y responder. Los recordatorios que envió la tienda aparecen en la misma conversación. Un punto en el menú indica que hay mensajes sin leer. Puede responder en cualquier momento a un cliente que dijo que sí a los mensajes, y a cualquier otra persona durante 7 días después de que escriba; un cliente que envía STOP queda marcado “sin mensajes” automáticamente. El dueño lo activa una sola vez en Ajustes > Comunicaciones > Mensajes en ambos sentidos.',
    },
  },
  {
    id: '2026-12-19-pos-line-photos',
    date: '2026-12-19',
    en: {
      title: 'See the piece on New sale',
      body: 'A piece with photos now shows its main photo next to its description on New sale. Press it to see it big and use the arrows to go through the others; +2, +3… on the photo says how many more there are. On the item page, the RFID tag and Sales channels cards moved to the right side, under Pricing.',
    },
    es: {
      title: 'Vea la pieza en Nueva venta',
      body: 'Una pieza con fotos muestra ahora su foto principal junto a la descripción en Nueva venta. Púlsela para verla en grande y use las flechas para ver las demás; +2, +3… en la foto dice cuántas más hay. En la página del artículo, las tarjetas de etiqueta RFID y de canales de venta pasaron al lado derecho, debajo de Precios.',
    },
  },
  {
    id: '2026-12-19-inventory-spot-fields-certificates',
    date: '2026-12-19',
    en: {
      title: 'Inventory: spot price when added, your own fields, diamond certificates',
      body: 'Every gold piece now keeps the gold spot price of the day it was added, and every silver piece the silver spot (Sourcing card on the item page). Sol saves it by itself. A new Custom fields card lets you add your own boxes to any piece: a label and its value, with labels you used before offered as you type. On a stone, press Add certificate to keep its lab, certificate number and the report details; press Edit on a stone already on the piece to add or fix them.',
    },
    es: {
      title: 'Inventario: precio spot al agregarla, campos propios, certificados de diamantes',
      body: 'Cada pieza de oro guarda ahora el precio spot del oro del día en que se agregó, y cada pieza de plata el de la plata (tarjeta Origen en la página del artículo). Sol lo guarda solo. Una nueva tarjeta Campos propios le permite agregar sus propias casillas a cualquier pieza: un nombre y su valor, y se le sugieren los nombres que ya usó. En una piedra, pulse Agregar certificado para guardar el laboratorio, el número de certificado y los detalles del informe; pulse Editar en una piedra que ya está en la pieza para agregarlos o corregirlos.',
    },
  },
  {
    id: '2026-12-19-channel-import',
    date: '2026-12-19',
    en: {
      title: 'Bring your Shopify or WooCommerce products into Sol',
      body: 'Settings → Integrations → Shopify (or WooCommerce) → Import products → Find products to import. Sol lists the products it does not have yet, all ticked; untick what should stay out and press Import. Each one in stock becomes its own Sol piece, with its photos. The first piece is linked to the product on the channel and Sol takes over: its count there becomes 1, and the other pieces sell at the counter. The channel gives no cost, so fill in each new piece\'s cost. Managers and the owner can do it.',
    },
    es: {
      title: 'Traiga a Sol sus productos de Shopify o WooCommerce',
      body: 'Ajustes → Integraciones → Shopify (o WooCommerce) → Importar productos → Buscar productos para importar. Sol muestra los productos que todavía no tiene, todos marcados; desmarque los que no quiera y pulse Importar. Cada unidad en existencia se vuelve su propia pieza de Sol, con sus fotos. La primera pieza queda vinculada al producto en el canal y Sol pasa a mandar: su cantidad allí pasa a 1 y las demás piezas se venden en el mostrador. El canal no da el costo: llene el costo de cada pieza nueva. Lo pueden hacer los gerentes y el dueño.',
    },
  },
  {
    id: '2026-12-19-card-id-limit',
    date: '2026-12-19',
    en: {
      title: "Card payments over a set amount need the customer's ID",
      body: "Protects the store against chargebacks. The owner sets an amount in Settings → General → ID for card payments (for example 200). A card payment at the counter of that amount or more (card reader, card machine, the card part of a split) then needs a customer whose ID is on file and not expired; above an optional second amount, also their phone and full address. Sol keeps the customer, their ID and who took the payment with each one, as proof. If something is missing the card is not charged and the screen says what to fix. A manager can let one payment through with a reason (or with their PIN on the clerk's screen).",
    },
    es: {
      title: 'Los pagos con tarjeta sobre un monto piden la identificación del cliente',
      body: 'Protege a la tienda contra contracargos. El dueño fija un monto en Ajustes → General → Identificación para pagos con tarjeta (por ejemplo 200). Un pago con tarjeta en el mostrador de ese monto o más (lector de tarjetas, máquina de tarjetas, la parte con tarjeta de un pago dividido) necesita entonces un cliente con identificación en el expediente y sin vencer; sobre un segundo monto opcional, también su teléfono y dirección completa. Sol guarda el cliente, su identificación y quién tomó el pago con cada uno, como prueba. Si falta algo no se cobra la tarjeta y la pantalla dice qué completar. Un gerente puede dejar pasar un pago con un motivo (o con su PIN en la pantalla del empleado).',
    },
  },
  {
    id: '2026-12-19-redeem-card-reader',
    date: '2026-12-19',
    en: {
      title: 'Redeem a pawn on the card reader',
      body: 'On a pawn ticket, Redeem now offers "Card reader" first (when the store has one). Press "Continue on the card reader": the payment window opens with the full payoff on the reader. Once the card is approved, the ticket is redeemed. "Card machine (already charged)" still only records a card you ran on the card machine.',
    },
    es: {
      title: 'Rescate un empeño con el lector de tarjetas',
      body: 'En un empeño, Rescatar ahora ofrece primero "Lector de tarjetas" (si la tienda tiene uno). Pulse "Continuar en el lector de tarjetas": se abre la ventana de pago con el pago total en el lector. Cuando se aprueba la tarjeta, el empeño queda rescatado. "Máquina de tarjetas (ya cobrado)" sigue solo registrando una tarjeta que pasó en la máquina.',
    },
  },
  {
    id: '2026-12-19-nfc-helper-startup',
    date: '2026-12-19',
    en: {
      title: 'Set up a shop computer in one step: NFC reader + label printer',
      body: 'On each shop computer: Settings → Tags & labels → RFID → Download the computer setup, unzip it and double-click "Set up this computer" once. It installs the NFC reader helper (it starts with the computer, as a small icon next to the clock — no window; right-click → Exit stops it) and fixes Chrome so the DYMO / Zebra label printer prints. Then close every Chrome window and open it again.',
    },
    es: {
      title: 'Configure una computadora en un paso: lector NFC + impresora de etiquetas',
      body: 'En cada computadora de la tienda: Ajustes → Etiquetas → RFID → Descargar la configuración de la computadora, descomprímala y haga doble clic una vez en "Set up this computer". Instala el programa del lector NFC (se abre con la computadora, como un pequeño icono junto al reloj, sin ventana; clic derecho → Salir lo cierra) y arregla Chrome para que imprima la impresora de etiquetas DYMO / Zebra. Luego cierre todas las ventanas de Chrome y ábralo otra vez.',
    },
  },
  {
    id: '2026-12-19-woocommerce',
    date: '2026-12-19',
    en: {
      title: 'Sell your Sol pieces on your WooCommerce site',
      body: 'A store with a WooCommerce (WordPress) site can now connect it: Settings → Integrations → WooCommerce → Open, then paste a REST API key from WordPress. Publish pieces from Inventory like with Shopify; a piece sold here leaves the site within seconds, and an order paid there becomes a sale here by itself (Sol also checks the site for orders every 5 minutes).',
    },
    es: {
      title: 'Venda sus piezas de Sol en su sitio WooCommerce',
      body: 'Una tienda con un sitio WooCommerce (WordPress) ya puede conectarlo: Ajustes → Integraciones → WooCommerce → Abrir, y pegue una clave de la API REST de WordPress. Publique piezas desde Inventario como con Shopify; una pieza vendida aquí sale del sitio en segundos, y un pedido pagado allí se convierte en una venta aquí por sí solo (Sol también revisa los pedidos del sitio cada 5 minutos).',
    },
  },
  {
    id: '2026-12-19-hearts-in-pipeline',
    date: '2026-12-19',
    en: {
      title: 'Every heart is a New opportunity in the Pipeline',
      body: 'When a customer saves a piece on your website or online store, a New card for that piece appears in Sales CRM → Pipeline, marked Saved online, for their salesperson. Work it like any other: contact them, set an appointment, and mark it Won or Lost.',
    },
    es: {
      title: 'Cada corazón es una oportunidad nueva',
      body: 'Cuando un cliente guarda una pieza en su sitio web o tienda en línea, aparece una tarjeta Nueva para esa pieza en CRM de ventas → Oportunidades, marcada Guardada en línea, para su vendedor. Trabájela como cualquier otra: contáctelo, haga una cita y márquela Ganada o Perdida.',
    },
  },
  {
    id: '2026-12-19-website-wishes-banner',
    date: '2026-12-19',
    en: {
      title: 'You now see when a shopper hearts a piece',
      body: 'When someone who is not a customer yet saves a piece on your website or online store, a blue bar shows at the top of every page and Sales CRM → Website wishes gets a dot. Press See them and put the piece on a customer (or dismiss it); the bar goes away when nothing is waiting. When a customer you already have saves a piece, a blue bar says who and which piece right away: Open goes to their Sales CRM, Got it puts the bar away.',
    },
    es: {
      title: 'Ahora ve cuando un comprador marca una pieza',
      body: 'Cuando alguien que todavía no es cliente guarda una pieza en su sitio web o tienda en línea, aparece una franja azul arriba en cada página y CRM de ventas → Deseos del sitio web muestra un punto. Pulse Verlas y ponga la pieza en un cliente (o descártela); la franja desaparece cuando no queda nada esperando. Cuando un cliente que ya tiene guarda una pieza, una franja azul dice enseguida quién y qué pieza: Abrir lleva a su CRM de ventas, Entendido quita la franja.',
    },
  },
  {
    id: '2026-12-19-name-sol-jewelry-suite',
    date: '2026-12-19',
    en: {
      title: 'Sol Pawn is now Sol Jewelry Suite',
      body: 'Same program, new name: the sign-in page, this page, the emails we send you and the app icon on your phone now say Sol Jewelry Suite. Nothing else changed.',
    },
    es: {
      title: 'Sol Pawn ahora es Sol Jewelry Suite',
      body: 'El mismo programa con otro nombre: la página de entrada, esta página, los correos que le enviamos y el ícono de la aplicación en su teléfono ahora dicen Sol Jewelry Suite. Nada más cambió.',
    },
  },
  {
    id: '2026-12-19-pawn-principal-change',
    date: '2026-12-19',
    en: {
      title: "Change a pawn's principal the same day",
      body: 'The customer took $100 and now wants $200 on the same items? A manager opens the ticket and presses Change principal: type the new amount and why, give the customer the difference from the pawn drawer (or take it back), then print the ticket again and have the customer sign it. The ticket keeps its number. It works until LeadsOnline has the ticket (overnight) or 24 hours pass, and before any payment.',
    },
    es: {
      title: 'Cambiar el capital de un empeño el mismo día',
      body: '¿El cliente se llevó $100 y ahora quiere $200 por las mismas piezas? Un gerente abre el empeño y presiona Cambiar el capital: escriba el monto nuevo y por qué, dele al cliente la diferencia de la caja de empeños (o recíbala de vuelta), y luego imprima el empeño otra vez y que el cliente lo firme. El empeño conserva su número. Funciona hasta que LeadsOnline tenga el empeño (de noche) o pasen 24 horas, y antes de cualquier pago.',
    },
  },
  {
    id: '2026-12-19-website-wishes',
    date: '2026-12-19',
    en: {
      title: 'Hearts from your website reach the Sales CRM',
      body: 'Shoppers can now save a piece to their wish list on your online store (Save to my wish list on each piece) and, once it is set up, on your own website. It lands on that customer\'s wish list, tagged Online store or Website. A shopper who is not on file yet waits on Sales CRM > Website wishes: put it on a customer, make a new customer (name, phone and email already filled in), or dismiss it. It also moves by itself when you add that customer later, and the next morning the salesperson gets a follow-up to reach out (Saved a piece online, Settings > Sales CRM).',
    },
    es: {
      title: 'Los corazones de su sitio web llegan al CRM de ventas',
      body: 'Los compradores ahora pueden guardar una pieza en su lista de deseos en su tienda en línea (Guardar en mi lista de deseos en cada pieza) y, cuando esté preparado, en su propio sitio web. Llega a la lista de deseos de ese cliente, con la etiqueta Tienda en línea o Sitio web. Un comprador que todavía no está registrado espera en CRM de ventas > Deseos del sitio web: póngalo en un cliente, cree un cliente nuevo (nombre, teléfono y correo ya llenos) o descártelo. También pasa solo cuando usted agrega ese cliente después, y a la mañana siguiente el vendedor recibe un seguimiento para comunicarse (Guardó una pieza en línea, Configuración > CRM de ventas).',
    },
  },
  {
    id: '2026-12-19-shopify-connect',
    date: '2026-12-19',
    en: {
      title: 'Connect your Shopify store',
      body: 'The owner can now connect the store\'s Shopify store: Settings > Integrations > Shopify > Open, type the Shopify address, approve Sol in Shopify, then pick the location. Pieces you publish from Inventory appear on Shopify with their price, text and photos, and leave it within seconds when they sell here. A paid Shopify order becomes a sale here by itself. Products already on Shopify can be linked by their exact SKU. Connecting adds the Sales channel add-on to your next Sol bill.',
    },
    es: {
      title: 'Conecte su tienda de Shopify',
      body: 'El dueño ya puede conectar la tienda de Shopify: Ajustes > Integraciones > Shopify > Abrir, escriba la dirección de Shopify, apruebe a Sol en Shopify y elija la ubicación. Las piezas que publica desde Inventario aparecen en Shopify con su precio, texto y fotos, y salen de allí en segundos cuando se venden aquí. Un pedido pagado en Shopify se convierte en una venta aquí por sí solo. Los productos que ya están en Shopify se pueden vincular por su SKU exacto. Conectar agrega el complemento Canal de venta a su próxima factura de Sol.',
    },
  },
  {
    id: '2026-12-19-online-store-qr-flyer',
    date: '2026-12-19',
    en: {
      title: 'Print a QR flyer for your online store',
      body: 'A one-page sign for the counter or the window: customers scan the QR code and your online store opens on their phone. It shows your logo, "Shop from your phone", your tagline and the store\'s web address. Pick portrait or landscape and English or Spanish, then press Print (turn on "Background graphics" in the print window so the colors print). The buttons are on the dashboard (top right: Print QR flyer, QR flyer — landscape, View public store) and in Settings > Online store. Your online store must be open to the public.',
    },
    es: {
      title: 'Imprima un volante con QR para su tienda en línea',
      body: 'Un letrero de una página para el mostrador o la vidriera: los clientes escanean el código QR y su tienda en línea se abre en su teléfono. Muestra su logo, "Compre desde su teléfono", su lema y la dirección web de la tienda. Elija vertical u horizontal e inglés o español, y pulse Imprimir (active "Gráficos de fondo" en la ventana de impresión para que salgan los colores). Los botones están en el panel principal (arriba a la derecha: Imprimir volante QR, Volante QR — horizontal, Ver tienda pública) y en Ajustes > Tienda en línea. Su tienda en línea tiene que estar abierta al público.',
    },
  },
  {
    id: '2026-12-19-every-website-billed',
    date: '2026-12-19',
    en: {
      title: 'Every website is now billed; your online store stays free',
      body: 'A website connected to Sol (one Sol builds or one your developer builds) now adds the website price to your Sol bill, the first one too, once Sol approves it. Your online store on Sol, the public catalog your customers open on their phone, stays free. Settings > Online store > Manage websites shows the price before you add one. Complimentary stores still pay nothing.',
    },
    es: {
      title: 'Ahora cada sitio web se cobra; su tienda en línea sigue gratis',
      body: 'Un sitio web conectado a Sol (uno que hace Sol o uno que hace su desarrollador) ahora suma el precio de sitio web a su factura de Sol, también el primero, cuando Sol lo aprueba. Su tienda en línea en Sol, el catálogo público que sus clientes abren en su teléfono, sigue siendo gratis. Ajustes > Tienda en línea > Administrar sitios web muestra el precio antes de agregar uno. Las tiendas de cortesía siguen sin pagar nada.',
    },
  },
  {
    id: '2026-12-19-sales-channels',
    date: '2026-12-19',
    en: {
      title: 'Getting ready for Shopify and WooCommerce',
      body: 'Sol is getting ready to sell your pieces on your own Shopify or WooCommerce store. Settings > Integrations now has a card for each (connecting is coming soon). Once one is connected: tick pieces in Inventory and press Publish to… to put them on it; a piece sold here leaves the channel within seconds; and an order paid there becomes a sale here by itself, outside the cash drawer. Online orders has two new tabs, Shopify / WooCommerce and Needs attention, for an order Sol could not turn into a sale (for example a piece already sold at the counter).',
    },
    es: {
      title: 'Preparando Shopify y WooCommerce',
      body: 'Sol se prepara para vender sus piezas en su propia tienda de Shopify o WooCommerce. Configuración > Integraciones ya tiene una tarjeta para cada una (conectar estará disponible pronto). Una vez conectada: marque piezas en Inventario y pulse Publicar en… para ponerlas allí; una pieza vendida aquí sale del canal en segundos; y un pedido pagado allí se convierte en una venta aquí por sí solo, fuera de la caja. Pedidos en línea tiene dos pestañas nuevas, Shopify / WooCommerce y Requieren atención, para un pedido que Sol no pudo convertir en venta (por ejemplo, una pieza ya vendida en el mostrador).',
    },
  },
  {
    id: '2026-12-19-portal-own-address',
    date: '2026-12-19',
    en: {
      title: 'Your customer portal on your own address',
      body: 'On the Chain plan the customer portal can run on an address of your own domain, like account.yourstore.com. Type it in Settings > Customer portal, add the DNS record the page shows, and press Check now until it says Live. Then your website\'s "My account" button and the sign-in emails use it. That address shows only your portal — never Sol\'s staff screens.',
    },
    es: {
      title: 'Su portal de clientes en su propia dirección',
      body: 'En el plan Chain el portal de clientes puede estar en una dirección de su propio dominio, como cuenta.sutienda.com. Escríbala en Ajustes > Portal de clientes, agregue el registro DNS que muestra la página y pulse Comprobar ahora hasta que diga Activa. Desde entonces el botón "Mi cuenta" de su sitio web y los correos de inicio de sesión la usan. Esa dirección solo muestra su portal, nunca las pantallas del personal de Sol.',
    },
  },
  {
    id: '2026-12-19-portal-link-website',
    date: '2026-12-19',
    en: {
      title: 'Your website can open your customer portal',
      body: 'On the Pro and Chain plans your website shows a "My account" button: it opens your customer portal with your logo and name, and only your customers can sign in there. Their tickets and balances stay in Sol — the website never sees them. The link is in Settings > Customer portal (owner).',
    },
    es: {
      title: 'Su sitio web puede abrir su portal de clientes',
      body: 'En los planes Pro y Chain su sitio web muestra un botón "Mi cuenta": abre su portal de clientes con su logo y su nombre, y solo sus clientes pueden entrar allí. Sus boletos y saldos se quedan en Sol; el sitio web nunca los ve. El enlace está en Ajustes > Portal de clientes (dueño).',
    },
  },
  {
    id: '2026-12-19-website-card-simple',
    date: '2026-12-19',
    en: {
      title: 'Website cards: one line says if it is connected',
      body: 'In Settings > Online store > Manage websites, each website\'s card is simpler: one line under its name says "Connected" (and when the last update was sent) or, in red, since when Sol could not reach the website. The technical parts — tokens, updates address, web addresses — are gone from a website Sol built, and on a website your developer connects they are tucked into "For your developer". You do not need to touch them.',
    },
    es: {
      title: 'Tarjetas de sitios web: una línea dice si está conectado',
      body: 'En Ajustes > Tienda en línea > Administrar sitios web, la tarjeta de cada sitio es más sencilla: una línea bajo su nombre dice "Conectado" (y cuándo se envió el último aviso) o, en rojo, desde cuándo Sol no ha podido llegar al sitio. Las partes técnicas — tokens, dirección de avisos, direcciones web — ya no salen en un sitio que hizo Sol, y en un sitio que conecta su desarrollador quedan guardadas en "Para su desarrollador". Usted no tiene que tocarlas.',
    },
  },
  {
    id: '2026-12-19-website-name-only',
    date: '2026-12-19',
    en: {
      title: 'Adding a website: just press Save',
      body: 'In Settings > Online store > Manage websites, the add form is already filled in with your shop\'s name; pick the style and which pieces it shows, and press Save website. There are no web addresses to type: the website sets them itself when your developer connects it. They are still there, if your developer asks, under "Advanced".',
    },
    es: {
      title: 'Agregar un sitio web: solo pulse Guardar',
      body: 'En Ajustes > Tienda en línea > Administrar sitios web, el formulario ya viene con el nombre de su tienda; elija el estilo y qué piezas muestra, y pulse Guardar sitio web. No hay direcciones web que escribir: el sitio las pone solo cuando su desarrollador lo conecta. Si su desarrollador las pide, siguen ahí, en "Avanzado".',
    },
  },
  {
    id: '2026-12-19-create-my-website',
    date: '2026-12-19',
    en: {
      title: 'Create my website: Sol builds your website',
      body: 'No web developer? In Settings > Online store > Manage websites, press "Create my website": Sol builds a website with your shop\'s name, details and pieces, at your-shop.soljewelrysuite.com, and it is live right away. Pick its style and which pieces it shows first; you can change both later. Your first website is included with your Sol plan. If something goes wrong, the website\'s card says what happened and shows "Try again".',
    },
    es: {
      title: 'Crear mi sitio web: Sol le hace su sitio web',
      body: '¿No tiene desarrollador web? En Ajustes > Tienda en línea > Administrar sitios web, pulse "Crear mi sitio web": Sol hace un sitio web con el nombre, los datos y las piezas de su tienda, en su-tienda.soljewelrysuite.com, y queda publicado al momento. Antes elija su estilo y qué piezas muestra; puede cambiar las dos cosas después. Su primer sitio web está incluido en su plan de Sol. Si algo sale mal, la tarjeta del sitio dice qué pasó y muestra "Intentar de nuevo".',
    },
  },
  {
    id: '2026-12-19-website-sandbox',
    date: '2026-12-19',
    en: {
      title: 'A test store for your web developer',
      body: 'While your website waits for Sol\'s approval, your web developer can build and test everything on a made-up store, "Sol Demo Jewelers", with fake pieces and test card payments that never charge anyone. They get its token themselves from the developer page (the "Developer documentation" link in Settings > Online store > Manage websites). Nothing they do there touches your store.',
    },
    es: {
      title: 'Una tienda de prueba para su desarrollador web',
      body: 'Mientras su sitio web espera la aprobación de Sol, su desarrollador web puede construir y probar todo en una tienda inventada, "Sol Demo Jewelers", con piezas falsas y pagos con tarjetas de prueba que nunca le cobran a nadie. Él mismo obtiene su token en la página para desarrolladores (el enlace "Documentación para desarrolladores" en Ajustes > Tienda en línea > Administrar sitios web). Nada de lo que haga ahí toca su tienda.',
    },
  },
  {
    id: '2026-12-19-website-approval',
    date: '2026-12-19',
    en: {
      title: 'Sol approves your website before it goes live',
      body: 'A website you add in Settings > Online store > Manage websites now starts as "Not live yet". When it is ready, press "Ask Sol to go live" in its Going live box. Sol reviews it and emails you the answer; once approved, you make its token there and give it to your web developer. A website is billed only from the day Sol approves it. Websites that were already working stay approved.',
    },
    es: {
      title: 'Sol aprueba su sitio web antes de que salga en vivo',
      body: 'Un sitio web que agregue en Ajustes > Tienda en línea > Administrar sitios web ahora empieza como "Todavía no está en vivo". Cuando esté listo, pulse "Pedir a Sol que lo publique" en su recuadro Salir en vivo. Sol lo revisa y le manda la respuesta por correo; una vez aprobado, usted crea su token ahí y se lo da a su desarrollador web. Un sitio web se cobra solo desde el día en que Sol lo aprueba. Los sitios que ya funcionaban siguen aprobados.',
    },
  },
  {
    id: '2026-12-19-pickup-qr-order-photos',
    date: '2026-12-19',
    en: {
      title: 'Pickup QR code on the ready email, and photos on order pages',
      body: 'When you press "Ready for pickup — notify customer" on an online order, the customer\'s email now carries a QR code with the order number and a reminder to bring a photo ID (the text message has the photo ID reminder too). At the counter, scan the code into "Scan a pickup code" on POS > Online orders, or into the search box at the top, and the order opens. You still check the ID and take the signature. Order pages — on Sol and on your own website — now show each piece\'s photo, even after it is sold.',
    },
    es: {
      title: 'Código QR de recogida en el correo de listo, y fotos en la página del pedido',
      body: 'Al pulsar "Listo para recoger — avisar al cliente" en un pedido en línea, el correo del cliente ahora trae un código QR con el número del pedido y un recordatorio de traer una identificación con foto (el mensaje de texto también recuerda la identificación). En el mostrador, escanee el código en "Escanear un código de recogida" en POS > Pedidos en línea, o en el buscador de arriba, y se abre el pedido. Igual revise la identificación y tome la firma. Las páginas de pedido —en Sol y en su propio sitio web— ahora muestran la foto de cada pieza, aun después de vendida.',
    },
  },
  {
    id: '2026-12-19-developer-docs',
    date: '2026-12-19',
    en: {
      title: 'Documentation for your own web developer',
      body: 'If your website is built by your own web developer, send them the new "Developer documentation" link in Settings > Online store > Manage websites, together with a token. It is a public page, in English and Spanish, that explains how a website reads your Sol catalog, checks out through Sol and gets updates — so they can connect it without calling us.',
    },
    es: {
      title: 'Documentación para su propio desarrollador web',
      body: 'Si su sitio web lo hace su propio desarrollador, mándele el nuevo enlace "Documentación para desarrolladores" de Ajustes > Tienda en línea > Administrar sitios web, junto con un token. Es una página pública, en inglés y español, que explica cómo un sitio lee su catálogo de Sol, cobra a través de Sol y recibe avisos, para que pueda conectarlo sin llamarnos.',
    },
  },
  {
    id: '2026-12-19-rfid-tags',
    date: '2026-12-19',
    en: {
      title: 'RFID / NFC tags on pieces and pawned items',
      body: 'Stores can now link an RFID or NFC tag to a piece or a pawned item. The owner turns it on in Settings > Tags & labels > RFID, where you also download the helper for the ACR122U NFC reader and try a tag with "Test read". Then: "Link RFID tag" on a piece or on a pawn ticket\'s item, "Tag pieces" on the inventory list to tag many pieces (barcode, then tag), and "Needs RFID tag" to see what is left. A linked tag works in every scan box — New sale, counts, the inventory search and transfers — just like the barcode. A sold piece\'s tag stops working by itself, and a forfeited pawn\'s tag moves to the new piece.',
    },
    es: {
      title: 'Etiquetas RFID / NFC en piezas y artículos empeñados',
      body: 'Las tiendas ahora pueden vincular una etiqueta RFID o NFC a una pieza o a un artículo empeñado. El dueño lo enciende en Configuración > Etiquetas > RFID, donde también descarga el ayudante del lector NFC ACR122U y prueba una etiqueta con "Prueba de lectura". Luego: "Vincular etiqueta RFID" en una pieza o en un artículo de una boleta, "Etiquetar piezas" en la lista de inventario para etiquetar muchas piezas (código de barras, luego etiqueta), y "Sin etiqueta RFID" para ver lo que falta. Una etiqueta vinculada funciona en cada casilla de escaneo — Nueva venta, conteos, la búsqueda de inventario y traspasos — igual que el código de barras. La etiqueta de una pieza vendida deja de funcionar sola, y la de un empeño perdido pasa a la nueva pieza.',
    },
  },
  {
    id: '2026-12-19-website-sets-addresses',
    date: '2026-12-19',
    en: {
      title: 'Your website sets its own addresses',
      body: 'Your website can now set its own web addresses, order page and product page in Sol — nothing to type in Settings > Online store > Manage websites. The card shows what the website saved.',
    },
    es: {
      title: 'Su sitio web registra sus propias direcciones',
      body: 'Su sitio web ahora puede registrar en Sol sus propias direcciones web, página de pedido y página de producto; no hay que escribir nada en Ajustes > Tienda en línea > Administrar sitios web. La tarjeta muestra lo que guardó el sitio.',
    },
  },
  {
    id: '2026-12-19-website-connects-itself',
    date: '2026-12-19',
    en: {
      title: 'Your website connects its updates by itself',
      body: "For stores with their own website connected to Sol: once the website's token is saved in the website builder, the website now gives Sol its updates address and gets its signing secret by itself — nothing to copy. In Settings > Online store > Manage websites, the website's card shows the address with \"Set by the website\". You can still change it or stop the updates there.",
    },
    es: {
      title: 'Su sitio web conecta sus avisos por sí solo',
      body: 'Para las tiendas con su propio sitio web conectado a Sol: una vez guardado el token del sitio en el creador del sitio, el sitio ahora le da a Sol su dirección de avisos y recibe su secreto de firma por sí solo — no hay nada que copiar. En Ajustes > Tienda en línea > Administrar sitios web, la tarjeta del sitio muestra la dirección con "Puesta por el sitio web". Aún puede cambiarla o detener los avisos ahí.',
    },
  },
  {
    id: '2026-12-19-website-pieces',
    date: '2026-12-19',
    en: {
      title: 'Choose which pieces each website shows',
      body: "For stores with their own website connected to Sol: each website can now show every piece of your public catalog or only the pieces with photos. In Settings > Online store > Manage websites, pick it under \"Pieces on this website\" on the website's card and press \"Save pieces\" — each choice says how many pieces it shows. With \"Only pieces with photos\", a piece appears on the website when its first photo is added and leaves when its last photo is removed, and the website cannot sell a piece it does not show.",
    },
    es: {
      title: 'Elija qué piezas muestra cada sitio web',
      body: 'Para las tiendas con su propio sitio web conectado a Sol: cada sitio web ahora puede mostrar todas las piezas de su catálogo público o solo las piezas con fotos. En Ajustes > Tienda en línea > Administrar sitios web, elíjalo en "Piezas en este sitio web" en la tarjeta del sitio y presione "Guardar piezas" — cada opción dice cuántas piezas muestra. Con "Solo piezas con fotos", una pieza aparece en el sitio cuando se le agrega su primera foto y sale cuando se le quita la última, y el sitio no puede vender una pieza que no muestra.',
    },
  },
  {
    id: '2026-12-19-another-website',
    date: '2026-12-19',
    en: {
      title: 'Your first website is included; add another one from its own button',
      body: "For stores with their own website connected to Sol: your first website is now included with your Sol plan, and each website after it adds the website price to your Sol bill (premium styles still add their own price). In Settings > Online store > Manage websites, the form to add one now opens from \"Add another website\" and says what it is — another website for this store, like a second shop front, that reads the same stock and checks out through Sol — and what it costs. A store with no website yet sees the form open, under \"Add your website\".",
    },
    es: {
      title: 'Su primer sitio web está incluido; agregue otro desde su propio botón',
      body: 'Para las tiendas con su propio sitio web conectado a Sol: su primer sitio web ahora está incluido en su plan de Sol, y cada sitio después de ese suma el precio de sitio web a su factura de Sol (los estilos premium siguen sumando su propio precio). En Ajustes > Tienda en línea > Administrar sitios web, el formulario para agregar uno ahora se abre con "Agregar otro sitio web" y dice qué es — otro sitio web para esta tienda, como una segunda vitrina, que lee el mismo inventario y cobra a través de Sol — y lo que cuesta. Una tienda sin sitio web ve el formulario abierto, bajo "Agregar su sitio web".',
    },
  },
  {
    id: '2026-12-19-website-addon',
    date: '2026-12-19',
    en: {
      title: 'Websites are an add-on to your Sol plan, with premium styles',
      body: "For stores with their own website connected to Sol: a website can now add to your Sol bill, and some styles are premium, with their own price. Settings > Online store > Manage websites shows what each one costs (like +$15/month) and asks before adding anything. Nothing is charged that day: it starts with your next Sol bill (after your trial, if you are in one), and what you remove comes off the next bill. Adding needs an active Sol subscription; removing always works. If your Sol subscription ends, your websites are turned off until it starts again. Stores whose websites are included see \"Included\".",
    },
    es: {
      title: 'Los sitios web son un complemento de su plan de Sol, con estilos premium',
      body: 'Para las tiendas con su propio sitio web conectado a Sol: un sitio web ahora puede sumar a su factura de Sol, y algunos estilos son premium, con su propio precio. Ajustes > Tienda en línea > Administrar sitios web muestra lo que cuesta cada uno (como +$15/mes) y pregunta antes de agregar algo. No se cobra nada ese día: empieza con su próxima factura de Sol (después de su prueba, si está en una), y lo que quite sale de la próxima factura. Agregar necesita una suscripción de Sol activa; quitar siempre funciona. Si su suscripción de Sol termina, sus sitios se apagan hasta que vuelva a empezar. Las tiendas con los sitios incluidos ven "Incluido".',
    },
  },
  {
    id: '2026-12-19-website-style',
    date: '2026-12-19',
    en: {
      title: "Choose your website's style in Sol",
      body: "For stores with their own website connected to Sol: the owner now picks how the website looks — Luxe, Modern or Deals, each in three colors (like Luxe · Noir, black and gold) — in Settings > Online store > Manage websites, under Style on the website's card. The website switches within about a minute. \"See the styles\" opens the live demos.",
    },
    es: {
      title: 'Elija el estilo de su sitio web en Sol',
      body: 'Para las tiendas con su propio sitio web conectado a Sol: el dueño ahora elige cómo se ve el sitio — Luxe, Modern o Deals, cada uno en tres colores (como Luxe · Negro, negro y dorado) — en Ajustes > Tienda en línea > Administrar sitios web, en Estilo, en la tarjeta del sitio. El sitio cambia en más o menos un minuto. "Ver los estilos" abre los ejemplos en vivo.',
    },
  },
  {
    id: '2026-12-19-branded-emails',
    date: '2026-12-19',
    en: {
      title: 'Emails to customers look like your store',
      body: "Every email the store sends a customer — reminders, repair quotes, tracking links, Sales CRM messages, portal invites — now comes inside your store's own header and footer: your logo (or your store's name on your color), your store color, and your address, phone and website at the bottom. The words of each message are the same as before. Your logo is the one in Settings > General, your color the one in Settings > Online store. A campaign you designed yourself goes out exactly as you made it.",
    },
    es: {
      title: 'Los correos a los clientes se ven como su tienda',
      body: 'Cada correo que la tienda envía a un cliente — recordatorios, cotizaciones de reparación, enlaces de seguimiento, mensajes del CRM de ventas, invitaciones al portal — ahora va dentro del encabezado y el pie de su propia tienda: su logo (o el nombre de su tienda en su color), el color de su tienda, y su dirección, teléfono y sitio web al final. Las palabras de cada mensaje son las mismas de antes. Su logo es el de Ajustes > General y su color el de Ajustes > Tienda en línea. Una campaña que usted diseñó sale tal como la hizo.',
    },
  },
  {
    id: '2026-12-19-store-website-updates',
    date: '2026-12-19',
    en: {
      title: 'Your website updates by itself',
      body: 'For stores with their own website connected to Sol: when a piece sells, changes price or comes back, the website now hears about it right away and shows it within about a minute, instead of at its next check. The owner sets it up in Settings > Online store > Manage websites, under Updates to the website.',
    },
    es: {
      title: 'Su sitio web se actualiza solo',
      body: 'Para las tiendas con su propio sitio web conectado a Sol: cuando una pieza se vende, cambia de precio o vuelve, el sitio ahora se entera enseguida y lo muestra en más o menos un minuto, en vez de en su próxima consulta. El dueño lo configura en Ajustes > Tienda en línea > Administrar sitios web, en Avisos al sitio web.',
    },
  },
  {
    id: '2026-12-19-store-websites',
    date: '2026-12-19',
    en: {
      title: 'Your own website, connected to Sol',
      body: 'The owner can now connect the store\'s own website to Sol, in Settings > Online store > Manage websites. The website shows your online catalog live and sends its checkout to Sol: the pieces, prices, tax and payments stay in Sol, and a piece is held the moment the shopper starts paying, so it is never sold twice. Orders from the website show on Online orders with a "Website" tag and are handled like any online order.',
    },
    es: {
      title: 'Su propio sitio web, conectado a Sol',
      body: 'El dueño ahora puede conectar el sitio web propio de la tienda a Sol, en Ajustes > Tienda en línea > Administrar sitios web. El sitio muestra su catálogo en línea al momento y manda el pago a Sol: las piezas, los precios, el impuesto y los pagos se quedan en Sol, y una pieza queda apartada en cuanto el cliente empieza a pagar, así que nunca se vende dos veces. Los pedidos del sitio aparecen en Pedidos en línea con la etiqueta "Sitio web" y se atienden como cualquier pedido en línea.',
    },
  },
  {
    id: '2026-12-19-sales-crm-automatic-follow-ups',
    date: '2026-12-19',
    en: {
      title: 'Sales CRM: automatic follow-ups',
      body: 'For stores with the Sales CRM: every morning, before the store opens, the program now adds follow-ups to your list by itself — a birthday or an anniversary coming, a thank-you a few days after a sale, a custom quote with no answer, a layaway paid off, a wish-list piece that came in or got cheaper, and an opportunity with nothing done for a week. They show on My day with an "Automatic" tag, for the customer\'s salesperson (or under "Nobody has these yet"). Birthday follow-ups are only for customers who have a salesperson. The program never texts or emails anyone: you make the contact. A manager turns each one on or off, and sets its days and the thank-you\'s minimum ($200 to start), in Settings > Sales CRM.',
    },
    es: {
      title: 'CRM de ventas: seguimientos automáticos',
      body: 'Para las tiendas con el CRM de ventas: cada mañana, antes de abrir la tienda, el programa ahora agrega seguimientos a su lista por sí solo — un cumpleaños o un aniversario que se acerca, agradecer unos días después de una venta, una cotización personalizada sin respuesta, un apartado pagado, una pieza de la lista de deseos que llegó o bajó de precio, y una oportunidad sin nada hecho en una semana. Aparecen en Mi día con la etiqueta "Automático", para el vendedor del cliente (o en "Nadie los tiene todavía"). Los seguimientos de cumpleaños son solo para clientes que tienen vendedor. El programa nunca le envía textos ni correos a nadie: usted hace el contacto. Un gerente activa o desactiva cada uno, y fija sus días y el mínimo para agradecer una venta ($200 al empezar), en Ajustes > CRM de ventas.',
    },
  },
  {
    id: '2026-12-18-sales-crm-wish-list',
    date: '2026-12-18',
    en: {
      title: 'Sales CRM: the wish list',
      body: 'For stores with the Sales CRM: each customer\'s Sales CRM page now has a Wish list. Add a piece from your stock (even one that already sold), an item from the supplier catalog, or type what they would like, with the occasion. Each wish shows what you have in stock for it right now, how many came in since it was added, and the price then and now. When the customer gets it, press Got it (and pick the sale if you like); Remove takes it off. Everything shows on the customer\'s timeline.',
    },
    es: {
      title: 'CRM de ventas: la lista de deseos',
      body: 'Para las tiendas con el CRM de ventas: la página CRM de ventas de cada cliente ahora tiene una Lista de deseos. Agregue una pieza de su inventario (aunque ya se haya vendido), un artículo del catálogo de proveedor, o escriba lo que quisiera, con la ocasión. Cada deseo muestra lo que tiene en existencia para él ahora mismo, cuántas llegaron desde que se agregó, y el precio de entonces y el de ahora. Cuando el cliente lo consiga, presione Ya lo tiene (y elija la venta si quiere); Quitar lo saca de la lista. Todo aparece en el historial del cliente.',
    },
  },
  {
    id: '2026-12-17-sales-crm-own-page',
    date: '2026-12-17',
    en: {
      title: 'Sales CRM: now on its own page',
      body: 'For stores with the Sales CRM: a customer\'s Sales CRM is no longer a tab of their record. Open the customer\'s record and press Sales CRM at the top: it opens on a page of its own, with the customer\'s name at the top to go back. Everything is where it was — salesperson, Contact, opportunities, follow-ups, dates, what they like, the timeline and notes. The customer\'s record opens faster, and old links and bookmarks still work.',
    },
    es: {
      title: 'CRM de ventas: ahora en su propia página',
      body: 'Para las tiendas con el CRM de ventas: el CRM de ventas de un cliente ya no es una pestaña de su ficha. Abra la ficha del cliente y presione CRM de ventas arriba: se abre en una página propia, con el nombre del cliente arriba para volver. Todo está donde estaba — vendedor, Contacto, oportunidades, seguimientos, fechas, lo que le gusta, el historial y las notas. La ficha del cliente abre más rápido, y los enlaces y marcadores viejos siguen funcionando.',
    },
  },
  {
    id: '2026-12-17-sales-crm-pipeline',
    date: '2026-12-17',
    en: {
      title: 'Sales CRM: opportunities and the Pipeline',
      body: 'For stores with the Sales CRM: write down what a customer is shopping for as an opportunity on their Sales CRM tab — what it is, about how much, and by when. Move it from New to Contacted, Appointment set and Quote given, then mark it Won or Lost (with the reason). The new Pipeline page, under Sales CRM in the menu, shows every open one by stage with its estimated value. A follow-up can now be about an opportunity, My day lists your opportunities that have no next step, and the Sales team page shows each person\'s open opportunities.',
    },
    es: {
      title: 'CRM de ventas: oportunidades',
      body: 'Para las tiendas con el CRM de ventas: anote lo que un cliente está buscando como una oportunidad en su pestaña CRM de ventas — qué es, cuánto vale más o menos y para cuándo. Muévala de Nueva a Contactado, Cita fijada y Cotización dada, y después márquela Ganada o Perdida (con el motivo). La nueva página Oportunidades, bajo CRM de ventas en el menú, muestra todas las abiertas por etapa con su valor estimado. Un seguimiento ahora puede ser sobre una oportunidad, Mi día muestra sus oportunidades sin próximo paso, y la página Equipo de ventas muestra las oportunidades abiertas de cada persona.',
    },
  },
  {
    id: '2026-12-16-sales-crm-timeline-messages',
    date: '2026-12-16',
    en: {
      title: 'Sales CRM: timeline, calls and visits, texts and emails',
      body: 'For stores with the Sales CRM: a customer\'s Sales CRM tab now has a Timeline of everything that happened with them (sales, layaways, repairs, messages, calls, notes), and a Contact card. Log a call or visit there, or send a text or email you write yourself. A message goes only to a customer marked "Opted in to marketing", and a text also needs their yes to texts; the form tells you why when it cannot send. A reply to a text is not read, so the program adds the store\'s phone number at the end of a text. Each call, visit or message can mark a follow-up done in the same step, and follow-ups now have Log and Message buttons. Managers can write ready-made messages under Settings, Sales CRM.',
    },
    es: {
      title: 'CRM de ventas: historial, llamadas y visitas, textos y correos',
      body: 'Para las tiendas con el CRM de ventas: la pestaña CRM de ventas de un cliente ahora tiene un Historial con todo lo que ha pasado con el cliente (ventas, apartados, reparaciones, mensajes, llamadas, notas) y una tarjeta de Contacto. Ahí puede anotar una llamada o una visita, o enviar un texto o un correo escrito por usted. Un mensaje solo sale a un cliente que tiene marcado "Acepta marketing", y un texto además necesita que haya dicho que sí a los textos; el formulario le dice por qué cuando no puede enviar. Las respuestas a un texto no se leen, por eso el programa agrega el teléfono de la tienda al final del texto. Cada llamada, visita o mensaje puede marcar un seguimiento como hecho en el mismo paso, y los seguimientos ahora tienen los botones Anotar y Mensaje. Los gerentes pueden escribir mensajes listos en Ajustes, CRM de ventas.',
    },
  },
  {
    id: '2026-12-15-sales-crm-follow-ups',
    date: '2026-12-15',
    en: {
      title: 'Sales CRM: follow-ups and My day',
      body: 'For stores with the Sales CRM: on a customer\'s Sales CRM tab, press Add follow-up to write down what you promised (a call, a visit, an appointment) and when. The new My day page in the side menu lists what is overdue, due today and coming up, with Done, Snooze and Call on each, and the dashboard tells you when you have follow-ups due. Choosing Text or Email on a follow-up is only a note for you: the program does not send anything. Managers get a Sales team page showing who has which customers, and can reassign everything of one person at once.',
    },
    es: {
      title: 'CRM de ventas: seguimientos y Mi día',
      body: 'Para las tiendas con el CRM de ventas: en la pestaña CRM de ventas de un cliente, presione Agregar seguimiento para anotar lo que prometió (una llamada, una visita, una cita) y cuándo. La nueva página Mi día en el menú lateral muestra lo atrasado, lo de hoy y lo próximo, con Hecho, Posponer y Llamar en cada uno, y el panel le avisa cuando tiene seguimientos pendientes. Elegir Mensaje de texto o Correo en un seguimiento es solo una nota para usted: el programa no envía nada. Los gerentes tienen la página Equipo de ventas, que muestra quién tiene cuáles clientes, y pueden reasignar todo lo de una persona de una vez.',
    },
  },
  {
    id: '2026-12-14-sales-crm-customer-tab',
    date: '2026-12-14',
    en: {
      title: 'Sales CRM: every customer can have a salesperson',
      body: 'For stores with the Sales CRM turned on: a customer\'s page has a new Sales CRM tab. It shows who the customer\'s salesperson is (the person who rings their next sale, layaway or custom quote, or whoever presses "Make this my customer"), their important dates, what they like (ring size, metals, budget) and notes for the staff. Having a salesperson never hides a customer from anyone.',
    },
    es: {
      title: 'CRM de ventas: cada cliente puede tener un vendedor',
      body: 'Para las tiendas con el CRM de ventas encendido: la página del cliente tiene una pestaña nueva, CRM de ventas. Muestra quién es el vendedor del cliente (quien registre su próxima venta, apartado o cotización, o quien presione "Hacerlo mi cliente"), sus fechas importantes, lo que le gusta (talla de anillo, metales, presupuesto) y notas para el personal. Tener vendedor nunca oculta un cliente a nadie.',
    },
  },
  {
    id: '2026-12-14-inventory-online-badge',
    date: '2026-12-14',
    en: {
      title: 'The inventory list shows which items are on the online store',
      body: 'On View inventory, a blue Online badge next to the status means the item is showing on the online store right now. No badge means it is not there: it is not Available, has no list price, is held for an order, or has "Hide from public catalog" ticked. Press the Online button above the list to see only the items that are online. Also: the sale page now shows discounts with a minus sign, like the receipt.',
    },
    es: {
      title: 'La lista de inventario muestra qué artículos están en la tienda en línea',
      body: 'En Ver inventario, una etiqueta azul En línea junto al estado indica que el artículo se muestra ahora en la tienda en línea. Sin etiqueta no está allí: no está Disponible, no tiene precio de lista, está apartado para un pedido o tiene marcado "Ocultar del catálogo público". Presione el botón En línea sobre la lista para ver solo los artículos que están en línea. Además: la página de la venta ahora muestra los descuentos con signo menos, como el recibo.',
    },
  },
  {
    id: '2026-12-14-price-in-cart-no-address',
    date: '2026-12-14',
    en: {
      title: 'Change an item\'s price right in the cart, and no address needed for a new customer',
      body: '(1) On New sale, click the price of an inventory piece or of a quick sale button\'s line in the cart and type the price you are selling it for. A lower price is recorded as that item\'s discount, figured from its original price (it shows under the price and in the totals as Item discounts, on the screen, on the receipt and on the sale\'s page). (2) Adding a new customer from New sale, Live sale, New repair ticket or a custom quote no longer asks for the address: first and last name are enough. A pawn or a buy still needs the full address.',
    },
    es: {
      title: 'Cambie el precio de un artículo en el carrito, y ya no se pide dirección para un cliente nuevo',
      body: '(1) En Nueva venta, haga clic en el precio de una pieza de inventario o de la línea de un botón de venta rápida en el carrito y escriba el precio al que lo vende. Un precio menor queda registrado como descuento de ese artículo, calculado desde su precio original (se ve debajo del precio y en los totales como Descuentos por artículo, en la pantalla, en el recibo y en la página de la venta). (2) Agregar un cliente nuevo desde Nueva venta, Venta en vivo, Nueva orden de reparación o una cotización ya no pide la dirección: nombre y apellido bastan. Un empeño o una compra sigue necesitando la dirección completa.',
    },
  },
  {
    id: '2026-12-14-store-credit-at-counter',
    date: '2026-12-14',
    en: {
      title: 'Store credit on New sale, and voiding a card-reader layaway payment',
      body: '(1) Store credit can now be used on New sale: when the customer has some, the Charge popup shows it at the top. Type how much to use, and take the rest the usual way. (2) A layaway payment taken on the card reader can now be voided: the card is refunded through Stripe as part of the void. (3) Cancelling a layaway with a cash refund is now recorded in one step, so it can never be left half done. (4) On repairs, a ticket awaiting approval moves on only with Approve quote, and the work-order board no longer lets a job start before its items are weighed in.',
    },
    es: {
      title: 'Crédito de tienda en Nueva venta, y anular un pago de apartado hecho en el lector',
      body: '(1) El crédito de tienda ya se puede usar en Nueva venta: cuando el cliente tiene, la ventana de Cobrar lo muestra arriba. Escriba cuánto usar y cobre el resto como siempre. (2) Un pago de apartado cobrado en el lector de tarjetas ya se puede anular: la tarjeta se reembolsa por Stripe como parte de la anulación. (3) Cancelar un apartado con reembolso en efectivo ahora se registra en un solo paso, así nunca queda a medias. (4) En reparaciones, una orden que espera aprobación solo avanza con Aprobar cotización, y el tablero ya no deja empezar un trabajo antes de pesar sus artículos.',
    },
  },
  {
    id: '2026-12-14-review-fixes',
    date: '2026-12-14',
    en: {
      title: 'Small fixes: Redeem receipt, bans, metal rates',
      body: 'After a check of every guide against the program: (1) Redeem on a pawn ticket now opens the receipt like any payment, and needs the pawn register open. (2) Banning a customer needs the permission to add customer alerts, and lifting a ban the permission to remove them (managers). (3) Changing the metal pay and sell rates on Spot prices is now a permission (managers); everyone else still sees the rates. (4) A layaway moved from Lightspeed shows its Lightspeed receipt number on its page. (5) The return screen now says a card on the reader is refunded at the end of the day, not right away.',
    },
    es: {
      title: 'Pequeños arreglos: recibo al rescatar, vetos, porcentajes de metales',
      body: 'Después de revisar cada guía contra el programa: (1) Rescatar un boleto de empeño ahora abre el recibo como cualquier pago, y necesita la caja de empeños abierta. (2) Vetar a un cliente necesita el permiso de agregar alertas de cliente, y quitar un veto el permiso de quitarlas (gerentes). (3) Cambiar los porcentajes de pago y venta de metales en Precios spot ahora es un permiso (gerentes); los demás siguen viendo los porcentajes. (4) Un apartado traído de Lightspeed muestra su número de recibo de Lightspeed en su página. (5) La pantalla de devoluciones ahora dice que una tarjeta del lector se reembolsa al final del día, no al instante.',
    },
  },
  {
    id: '2026-12-11-tag-short-number',
    date: '2026-12-11',
    en: {
      title: 'Price tags: a short, larger item number',
      body: 'A tag now prints only the six digits of the item number (003384 instead of EAR-AU-003384), in bold and twice as large. Scanning or typing the short number finds the piece. In Settings > Tags you can make it larger still (DYMO: "Number size"), or tick "Legacy code instead of the number" to print the code from your old system. Reprint a tag to get the new look.',
    },
    es: {
      title: 'Etiquetas de precio: número de artículo corto y más grande',
      body: 'La etiqueta ahora imprime solo los seis dígitos del número del artículo (003384 en lugar de EAR-AU-003384), en negrita y al doble de tamaño. Escanear o escribir el número corto encuentra la pieza. En Ajustes > Etiquetas puede agrandarlo más (DYMO: "Tamaño del número") o marcar "Código anterior en lugar del número" para imprimir el código de su sistema anterior. Reimprima una etiqueta para verla con el nuevo formato.',
    },
  },
  {
    id: '2026-12-11-assistant-new-chat',
    date: '2026-12-11',
    en: {
      title: 'The assistant starts fresh',
      body: 'The chat now has a "New chat" button at the top to clear it. And a chat you left alone for 5 minutes opens empty the next time, so an old question is not waiting for you. Open it again sooner and it is still there, in case you need to say what did not work.',
    },
    es: {
      title: 'El asistente empieza de nuevo',
      body: 'El chat ahora tiene un botón "Nueva conversación" arriba para borrarlo. Y una conversación que dejó sola por 5 minutos se abre vacía la próxima vez, así no le espera una pregunta vieja. Si lo abre antes, sigue ahí, por si necesita decir qué no funcionó.',
    },
  },
  {
    id: '2026-12-11-live-sale-layaway-ok',
    date: '2026-12-11',
    en: {
      title: '"Layaway OK" is now "Live sale: layaway OK"',
      body: 'The box on an inventory item was renamed to say what it does: it only decides whether the winner of a live sale is offered a layaway for that piece. It never limited a layaway made at the counter, and still does not: on New sale any piece can go on layaway. No piece was changed.',
    },
    es: {
      title: '"Se puede apartar" ahora es "En vivo: se puede apartar"',
      body: 'La casilla de un artículo de inventario cambió de nombre para decir lo que hace: solo decide si al ganador de un en vivo se le ofrece apartar esa pieza. Nunca limitó un apartado hecho en el mostrador, y sigue sin hacerlo: en Nueva venta cualquier pieza se puede apartar. No se cambió ninguna pieza.',
    },
  },
  {
    id: '2026-12-11-repair-deposit-quote-profit',
    date: '2026-12-11',
    en: {
      title: 'Repairs: deposit at drop-off, the quote goes to the customer, profit by permission',
      body: 'Three changes on repair tickets. (1) The Deposit box on New repair ticket now records the money: type the amount, pick how it was paid, and it is on the ticket and in the drawer when the ticket opens. (2) "Request approval" now sends the customer the quote by text (only if they said yes to texts) or email, and tells you whether it went out. If it did not, call them. (3) Profit / loss on a ticket now shows only to owners and managers, unless an owner gives it to a role in Settings > Roles.',
    },
    es: {
      title: 'Reparaciones: depósito al recibir, el presupuesto llega al cliente, ganancia por permiso',
      body: 'Tres cambios en las órdenes de reparación. (1) La casilla Depósito de Nueva reparación ahora registra el dinero: escriba la cantidad, elija cómo se pagó, y queda en la orden y en la caja al abrirla. (2) "Solicitar aprobación" ahora envía el presupuesto al cliente por mensaje de texto (solo si aceptó recibir textos) o por correo, y le dice si salió. Si no salió, llámelo. (3) La ganancia / pérdida de una orden ahora la ven solo dueños y gerentes, a menos que un dueño la dé a un rol en Ajustes > Roles.',
    },
  },
  {
    id: '2026-12-11-assistant',
    date: '2026-12-11',
    en: {
      title: 'Ask the assistant',
      body: 'A new chat button at the top of every page. Ask it how to do something ("How do I void a layaway payment?") or ask about a customer, a ticket, a layaway or a repair, in English or Spanish. It reads the guides and your store\'s records and gives you a button to the right page. It cannot change anything. Check an amount on the ticket before taking money, and use the thumbs under each answer to tell us how it did.',
    },
    es: {
      title: 'Pregunte al asistente',
      body: 'Un nuevo botón de chat arriba en cada página. Pregúntele cómo hacer algo ("¿Cómo anulo un pago de un apartado?") o pregunte por un cliente, una boleta, un apartado o una reparación, en inglés o español. Lee las guías y los registros de su tienda y le da un botón a la página correcta. No puede cambiar nada. Revise el monto en la boleta antes de cobrar, y use los pulgares debajo de cada respuesta para decirnos cómo le fue.',
    },
  },
  {
    id: '2026-12-11-app-name-in-menu',
    date: '2026-12-11',
    en: {
      title: 'The program\'s name moved to the menu',
      body: 'The name at the top of the page is now at the top of the side menu. Press it to go to the dashboard.',
    },
    es: {
      title: 'El nombre del programa pasó al menú',
      body: 'El nombre que estaba arriba en la página ahora está arriba en el menú lateral. Púlselo para ir al panel.',
    },
  },
  {
    id: '2026-12-10-menu-new-look',
    date: '2026-12-10',
    en: {
      title: 'A new look for the side menu',
      body: 'The side menu is now dark onyx with champagne highlights. The page you are on is marked with a thin bar on the left instead of a filled box. Nothing moved: every link is where it was.',
    },
    es: {
      title: 'Un nuevo aspecto para el menú lateral',
      body: 'El menú lateral ahora es ónix oscuro con detalles en champán. La página en la que está se marca con una barra fina a la izquierda en vez de un recuadro relleno. Nada cambió de lugar: cada enlace está donde estaba.',
    },
  },
  {
    id: '2026-12-10-how-to-videos',
    date: '2026-12-10',
    en: {
      title: 'How-to videos',
      body: 'A new link in the menu, How-to videos, has short videos that show how to do things in Sol Jewelry Suite, by topic. Press a video to play it.',
    },
    es: {
      title: 'Videos de ayuda',
      body: 'Un enlace nuevo en el menú, Videos de ayuda, tiene videos cortos que muestran cómo hacer las cosas en Sol Jewelry Suite, por tema. Pulse un video para verlo.',
    },
  },
  {
    id: '2026-12-10-answer-banner',
    date: '2026-12-10',
    en: {
      title: 'Answers to your reports show at the top',
      body: 'When Sol Jewelry Suite answers a problem you reported, a blue banner shows at the top of every page until you open the answer.',
    },
    es: {
      title: 'Las respuestas a sus reportes salen arriba',
      body: 'Cuando Sol Jewelry Suite responde un problema que usted reportó, una franja azul aparece arriba en cada página hasta que abra la respuesta.',
    },
  },
  {
    id: '2026-12-10-report-button',
    date: '2026-12-10',
    en: {
      title: 'Report a problem from any page',
      body: 'The bug button at the top of every page takes a picture of the screen (it asks first; choose this tab and press Share) and opens Report a problem with the picture already attached and the page noted. Fill in what happened and press Send.',
    },
    es: {
      title: 'Reportar un problema desde cualquier página',
      body: 'El botón del insecto arriba en cada página toma una imagen de la pantalla (pregunta primero; elija esta pestaña y pulse Compartir) y abre Reportar un problema con la imagen ya adjunta y la página anotada. Escriba qué pasó y pulse Enviar.',
    },
  },
  {
    id: '2026-12-10-help-updates',
    date: '2026-12-10',
    en: {
      title: 'Help & updates',
      body: 'This page. "What\'s new" lists every change to Sol Jewelry Suite; a dot on Help & updates in the menu means there is something you have not seen. "Report a problem" sends a problem or a question straight to Sol Jewelry Suite, with screenshots — you will see the answer here.',
    },
    es: {
      title: 'Ayuda y novedades',
      body: 'Esta página. "Novedades" muestra cada cambio de Sol Jewelry Suite; un punto en Ayuda y novedades en el menú quiere decir que hay algo que no ha visto. "Reportar un problema" envía un problema o una pregunta directo a Sol Jewelry Suite, con capturas de pantalla — la respuesta aparece aquí.',
    },
  },
  {
    id: '2026-12-10-repair-photo-move',
    date: '2026-12-10',
    en: {
      title: 'Move a repair photo to another item',
      body: 'On a repair ticket, each photo in the item window has "Move to…": send a photo taken for the wrong item to another item on the ticket, or to a new item.',
    },
    es: {
      title: 'Mover una foto de reparación a otro artículo',
      body: 'En una orden de reparación, cada foto en la ventana del artículo tiene "Mover a…": mande una foto tomada para el artículo equivocado a otro artículo de la orden, o a un artículo nuevo.',
    },
  },
  {
    id: '2026-12-10-envelope-numbers',
    date: '2026-12-10',
    en: {
      title: 'Envelope numbers continue your own',
      body: '"Give me the next number" now continues from the highest envelope number on your repairs and layaways, typed or not.',
    },
    es: {
      title: 'Los números de sobre siguen los suyos',
      body: '"Dame el próximo número" ahora sigue desde el número de sobre más alto de sus reparaciones y apartados, escrito a mano o no.',
    },
  },
  {
    id: '2026-12-10-quick-intake-phone',
    date: '2026-12-10',
    en: {
      title: 'A phone just for repair intake',
      body: 'Repair > Quick intake has a big number pad for the envelope number. An owner can lock one employee to Quick intake only (Team > the employee), for a phone that stays signed in at the bench.',
    },
    es: {
      title: 'Un teléfono solo para recibir reparaciones',
      body: 'Reparación > Recepción rápida tiene un teclado grande para el número de sobre. El dueño puede limitar a un empleado a solo Recepción rápida (Equipo > el empleado), para un teléfono que se queda abierto en el banco.',
    },
  },
  {
    id: '2026-12-10-customer-alerts',
    date: '2026-12-10',
    en: {
      title: 'Customer alerts',
      body: 'On a customer\'s page, add an alert that comes up when the customer is picked for a pawn, buy, sale, layaway or repair. A blocking alert stops the transaction until a manager approves it (signed in, or with their PIN).',
    },
    es: {
      title: 'Alertas de cliente',
      body: 'En la página del cliente, agregue una alerta que aparece cuando se elige al cliente para un empeño, compra, venta, apartado o reparación. Una alerta que bloquea detiene la transacción hasta que un gerente la apruebe (con su sesión o su PIN).',
    },
  },
  {
    id: '2026-12-10-inventory-one-row',
    date: '2026-12-10',
    en: {
      title: 'Inventory: one row per item',
      body: 'The inventory list shows each item once with how many pieces are available. Click "N pieces" to see them, or "Every piece" for the old list.',
    },
    es: {
      title: 'Inventario: una fila por artículo',
      body: 'La lista de inventario muestra cada artículo una vez con cuántas piezas hay disponibles. Pulse "N piezas" para verlas, o "Cada pieza" para la lista de antes.',
    },
  },
  {
    id: '2026-12-09-supplier-catalog',
    date: '2026-12-09',
    en: {
      title: 'Supplier catalog',
      body: 'Inventory > Supplier catalog: look up a Quality Gold style number, fill the item from their page, and add it to inventory or receive it on a vendor receipt — the pictures come with it.',
    },
    es: {
      title: 'Catálogo de proveedor',
      body: 'Inventario > Catálogo de proveedor: busque un número de estilo de Quality Gold, llene el artículo desde su página y agréguelo al inventario o recíbalo en una recepción del proveedor — las fotos vienen con él.',
    },
  },
  {
    id: '2026-12-09-returns',
    date: '2026-12-09',
    en: {
      title: 'Returns: split refunds and Undo',
      body: 'A return can refund part on the card and the rest another way. The card part goes back at the end of the day, so a return issued by mistake can still be undone (Sale page > Returns > Undo return).',
    },
    es: {
      title: 'Devoluciones: reembolso dividido y Deshacer',
      body: 'Una devolución puede reembolsar una parte a la tarjeta y el resto de otra forma. La parte de la tarjeta se devuelve al final del día, así que una devolución hecha por error todavía se puede deshacer (Venta > Devoluciones > Deshacer devolución).',
    },
  },
  {
    id: '2026-12-09-layaway-return-items',
    date: '2026-12-09',
    en: {
      title: 'Return some items of a layaway',
      body: 'On a layaway\'s page, tick the items to return. What the customer paid stays on the layaway for the items left; anything paid beyond the new total goes back.',
    },
    es: {
      title: 'Devolver algunos artículos de un apartado',
      body: 'En la página del apartado, marque los artículos a devolver. Lo que el cliente pagó se queda en el apartado para los artículos que quedan; lo pagado de más se le devuelve.',
    },
  },
]

/**
 * The three helpers below take the list a store sees — the code's entries
 * plus any admin update pushed to stores (`storeWhatsNew`, store-updates.ts).
 * Left out, it is the code's list alone.
 */

/** The newest entry's id ('' when the list is empty). */
export function latestWhatsNewId(list: readonly WhatsNewEntry[] = WHATS_NEW): string {
  return list[0]?.id ?? ''
}

/** Is there an entry the person has not seen? */
export function hasUnseenWhatsNew(seen: string | null | undefined, list: readonly WhatsNewEntry[] = WHATS_NEW): boolean {
  return unseenWhatsNewIds(seen, list).size > 0
}

/**
 * Entries newer than the one the person saw last (all of them when none).
 * When the stored id is no longer in the list (its entry was taken out, or a
 * pushed admin update was pulled back), only entries dated AFTER it are new —
 * never the whole list again.
 */
export function unseenWhatsNewIds(seen: string | null | undefined, list: readonly WhatsNewEntry[] = WHATS_NEW): Set<string> {
  const out = new Set<string>()
  const known = !!seen && list.some((e) => e.id === seen)
  const seenDate = seen && !known && /^\d{4}-\d{2}-\d{2}/.test(seen) ? seen.slice(0, 10) : null
  for (const e of list) {
    if (e.id === seen) break
    if (seenDate && (e.sort ?? e.date) <= seenDate) break
    out.add(e.id)
  }
  return out
}
