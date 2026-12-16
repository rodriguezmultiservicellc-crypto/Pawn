import { z } from 'zod'

/**
 * Sol Jewelry Suite's public Terms of Service (/terms) and Privacy Policy (/privacy)
 * (patches/0173). The superadmin edits them at /admin/legal-pages; they are
 * stored in platform_settings key 'legal_pages' as { en, es }, each
 * { terms, privacy }, and merged OVER the defaults below — a blank title or
 * an empty section list falls back, so a fresh install shows this text.
 *
 * Both languages are kept (rule 6): the page shows the visitor's language.
 * In a section body a line starting with "- " or "• " is a bullet; a blank
 * line starts a new paragraph (`legalBlocks`).
 *
 * NOT stored here: the contact block (from /admin/contact, rendered live)
 * and the "Last updated" date (platform_settings.updated_at).
 *
 * The default text is a starting point written for how Sol Jewelry Suite works
 * today. Have counsel review it before relying on it.
 */

export type LegalLang = 'en' | 'es'
export type LegalDocKey = 'terms' | 'privacy'
export type LegalSection = { heading: string; body: string }
export type LegalDoc = { title: string; intro: string; sections: LegalSection[] }
export type LegalLangContent = Record<LegalDocKey, LegalDoc>
export type LegalContent = Record<LegalLang, LegalLangContent>

export const LEGAL_LIMITS = { title: 200, intro: 4000, heading: 200, body: 12000, sections: 60 } as const

const sectionSchema = z.object({
  heading: z.string().trim().max(LEGAL_LIMITS.heading),
  body: z.string().trim().max(LEGAL_LIMITS.body),
})
const docSchema = z.object({
  title: z.string().trim().max(LEGAL_LIMITS.title),
  intro: z.string().trim().max(LEGAL_LIMITS.intro),
  sections: z.array(sectionSchema).max(LEGAL_LIMITS.sections),
})
const langSchema = z.object({ terms: docSchema, privacy: docSchema })
export const legalContentSchema = z.object({ en: langSchema, es: langSchema })

export const DEFAULT_LEGAL_CONTENT: LegalContent = {
  en: {
    terms: {
      title: 'Terms of Service',
      intro:
        'These terms govern your shop’s use of Sol Jewelry Suite, software made by Rodriguez Multi Service LLC (“we”, “us”). By creating an account or using Sol Jewelry Suite you agree to them.',
      sections: [
        {
          heading: 'What Sol Jewelry Suite is',
          body: 'Sol Jewelry Suite is software for running a pawn, jewelry and repair shop: pawn loans, buys, repair tickets, retail sales and layaways, inventory, customers, messages to customers, an online store, and compliance reports. You get a license to use the platform; you do not buy the software. We may add, change or retire features over time.',
        },
        {
          heading: 'Your account and your staff',
          body: '- You may add staff with the roles Sol Jewelry Suite offers (owner, manager, clerk, repair technician, appraiser).\n- You are responsible for everything done under your account and for keeping logins private.\n- Tell us right away if you think an account was used without permission.',
        },
        {
          heading: 'Your legal duties stay yours',
          body: 'Sol Jewelry Suite helps you keep records, but your shop is the licensed business. You remain responsible for:\n- Following every law that applies to your shop: pawnbroker and secondhand-dealer laws (in Florida, Fla. Stat. § 539.001 and chapter 538), finance-charge limits, holding periods, police reporting, sales tax, firearms rules and consumer-protection laws.\n- Checking that the rates, terms, notices and settings you enter are right for your state.\n- Sending police reports on time and checking that they were accepted.\n- Getting your customers’ consent before you text them.\nSol Jewelry Suite is not a law firm and does not give legal, tax or accounting advice.',
        },
        {
          heading: 'What we ask of you',
          body: '- No illegal use: no stolen property, fraud, money laundering, or anything a law forbids.\n- Enter true information about your customers and transactions.\n- Do not try to reach another shop’s data, break the platform’s security, or overload it.\n- Keep your subscription current.',
        },
        {
          heading: 'Payments and money',
          body: 'Card payments are processed by Stripe through your shop’s own Stripe account; you agree to Stripe’s terms when you connect it. We do not hold your shop’s or your customers’ money. Cash, Zelle and other payments you record are your shop’s own records.',
        },
        {
          heading: 'AI features',
          body: 'Some features (for example “Describe from photo” and voice intake) send the photo or recording to an AI provider to suggest a description. They run only when a clerk presses the button. Suggestions can be wrong: a clerk must check every item before the ticket is issued, and you are responsible for what is written on it.',
        },
        {
          heading: 'Billing and cancellation',
          body: 'Subscriptions are billed through Stripe on the plan and cycle shown when you subscribe. We may change prices or plans going forward; we will give you at least 30 days’ notice by email or inside the app before a higher price applies to you. You may cancel at any time; your plan runs to the end of the period you paid for. Ask us for a copy of your data before you leave — see the Privacy Policy.',
        },
        {
          heading: 'Our intellectual property',
          body: 'The Sol Jewelry Suite platform, its software, design, documentation and brand belong to Rodriguez Multi Service LLC. You may not copy, resell, reverse engineer or build a competing product from it.',
        },
        {
          heading: 'Suspension',
          body: 'We may suspend or end access if an account breaks these terms or the law, puts other shops or the platform at risk, or leaves a balance unpaid. When we can, we will warn you first.',
        },
        {
          heading: 'Availability, disclaimer and limit of liability',
          body: 'Sol Jewelry Suite is provided “as is” and “as available”. Maintenance, provider outages and events beyond our control can interrupt it. To the fullest extent the law allows, we are not liable for indirect, incidental or consequential damages, lost profits or lost data, and our total liability is limited to the fees you paid us in the twelve months before the claim.',
        },
        {
          heading: 'Governing law',
          body: 'These terms are governed by the laws of the State of Florida. Disputes are resolved in the state or federal courts in Hillsborough County, Florida.',
        },
        {
          heading: 'Changes to these terms',
          body: 'We may update these terms. The date at the top of this page shows the latest version. If a change is material we will tell you by email or inside the app. Using Sol Jewelry Suite after a change means you accept it.',
        },
      ],
    },
    privacy: {
      title: 'Privacy Policy',
      intro:
        'This policy explains what information Sol Jewelry Suite keeps, why, and who can see it. Your shop decides what to record about its customers; we process that information on your shop’s behalf.',
      sections: [
        {
          heading: 'Your shop’s data belongs to your shop',
          body: 'We do not sell your data, rent it, use it for advertising, or use it to train AI models. We do not build profiles of your customers across shops.',
        },
        {
          heading: 'What we keep',
          body: '- What your staff enter: shop settings, customers (including ID details and ID images the law requires for pawns and buys), pawn tickets, buys, repairs, sales, layaways, inventory, photos, signatures and messages.\n- Account details of your staff: name, email, role, language.\n- Technical records any web service keeps: sign-in times, IP address, browser, and an audit log of changes, used for security and support.\n- Billing identifiers from Stripe. Card numbers never reach our servers.',
        },
        {
          heading: 'Market data',
          body: 'Unless a shop turns it off (Settings), Sol Jewelry Suite adds the prices of its pawns, buys and sales to an anonymous market index. Only totals across shops are shown, and only to the Sol Jewelry Suite operator; no shop, customer or employee is ever named.',
        },
        {
          heading: 'Who can see it',
          body: '- Your shop’s staff, according to their role. Each shop’s data is separated in the database.\n- Our staff, only to support you or keep the platform running. Changes are logged.\n- Other shops: never.\n- Authorities, when your shop sends a report (for example to LeadsOnline) or when the law requires it.',
        },
        {
          heading: 'Service providers',
          body: 'We use these providers, each only for its job: Supabase (database and file storage, United States), Vercel (hosting), Stripe (payments), Resend (email), Twilio (text and WhatsApp messages), Anthropic and OpenAI (only when a clerk uses an AI feature, to read a photo or a recording), and LeadsOnline (the police reports your shop sends).',
        },
        {
          heading: 'Security',
          body: 'Data is encrypted in transit and at rest. Files such as ID images and photos are private and opened only through short-lived links. No system is perfectly secure; we will tell affected shops promptly if we learn of a breach of their data.',
        },
        {
          heading: 'How long we keep it',
          body: 'Your shop’s records are kept while your account is active and for as long as the law requires them to be kept (in Florida, pawn and purchase records for at least three years after the transaction). A shop may turn on automatic removal of a deleted customer’s ID files once the retention period has passed.',
        },
        {
          heading: 'Texts and emails to customers',
          body: 'Sol Jewelry Suite sends a customer a text or WhatsApp message only after the shop records that customer’s consent. A customer can reply STOP at any time; email messages carry an unsubscribe link.',
        },
        {
          heading: 'Your choices and rights',
          body: 'You may ask us for a copy of your shop’s data, to correct it, or to delete it once the law no longer requires it to be kept. A shop’s customer who wants to see, correct or delete their information should ask the shop; we will help the shop answer. We may need to confirm who is asking before we act.',
        },
        {
          heading: 'Changes to this policy',
          body: 'We may update this policy. The date at the top of this page shows the latest version; we will tell shops about material changes.',
        },
      ],
    },
  },
  es: {
    terms: {
      title: 'Términos de servicio',
      intro:
        'Estos términos rigen el uso de Sol Jewelry Suite por su tienda, un software de Rodriguez Multi Service LLC (“nosotros”). Al crear una cuenta o usar Sol Jewelry Suite, usted los acepta.',
      sections: [
        {
          heading: 'Qué es Sol Jewelry Suite',
          body: 'Sol Jewelry Suite es un software para administrar una casa de empeño, joyería y taller de reparación: préstamos de empeño, compras, órdenes de reparación, ventas y apartados, inventario, clientes, mensajes a clientes, una tienda en línea y reportes de cumplimiento. Usted recibe una licencia de uso; no compra el software. Podemos agregar, cambiar o retirar funciones con el tiempo.',
        },
        {
          heading: 'Su cuenta y su personal',
          body: '- Puede agregar personal con los roles que ofrece Sol Jewelry Suite (dueño, gerente, dependiente, técnico de reparación, tasador).\n- Usted es responsable de todo lo que se haga con su cuenta y de mantener privados los accesos.\n- Avísenos enseguida si cree que una cuenta se usó sin permiso.',
        },
        {
          heading: 'Sus obligaciones legales siguen siendo suyas',
          body: 'Sol Jewelry Suite le ayuda a llevar los registros, pero el negocio con licencia es su tienda. Usted sigue siendo responsable de:\n- Cumplir todas las leyes que aplican a su tienda: leyes de casas de empeño y de comerciantes de artículos usados (en Florida, Fla. Stat. § 539.001 y el capítulo 538), límites de cargos financieros, períodos de retención, reportes a la policía, impuesto sobre ventas, reglas de armas de fuego y leyes de protección al consumidor.\n- Verificar que las tasas, plazos, avisos y ajustes que usted ingresa sean correctos para su estado.\n- Enviar a tiempo los reportes a la policía y comprobar que fueron aceptados.\n- Obtener el consentimiento de sus clientes antes de enviarles mensajes de texto.\nSol Jewelry Suite no es un bufete de abogados y no da asesoría legal, fiscal ni contable.',
        },
        {
          heading: 'Lo que le pedimos',
          body: '- Ningún uso ilegal: nada de mercancía robada, fraude, lavado de dinero ni nada que la ley prohíba.\n- Ingrese información verdadera sobre sus clientes y transacciones.\n- No intente acceder a los datos de otra tienda, romper la seguridad de la plataforma ni sobrecargarla.\n- Mantenga su suscripción al día.',
        },
        {
          heading: 'Pagos y dinero',
          body: 'Los pagos con tarjeta los procesa Stripe a través de la propia cuenta de Stripe de su tienda; al conectarla usted acepta los términos de Stripe. No guardamos el dinero de su tienda ni de sus clientes. El efectivo, Zelle y otros pagos que usted registra son registros propios de su tienda.',
        },
        {
          heading: 'Funciones de inteligencia artificial',
          body: 'Algunas funciones (por ejemplo “Describir desde foto” y la toma por voz) envían la foto o la grabación a un proveedor de IA para sugerir una descripción. Solo funcionan cuando un dependiente presiona el botón. Las sugerencias pueden estar equivocadas: un dependiente debe revisar cada artículo antes de emitir el ticket, y usted es responsable de lo que quede escrito en él.',
        },
        {
          heading: 'Facturación y cancelación',
          body: 'Las suscripciones se cobran a través de Stripe según el plan y el ciclo que se muestran al suscribirse. Podemos cambiar precios o planes hacia adelante; le avisaremos con al menos 30 días por correo o dentro de la aplicación antes de que se le aplique un precio mayor. Puede cancelar en cualquier momento; su plan sigue hasta el final del período pagado. Pídanos una copia de sus datos antes de irse — vea la Política de privacidad.',
        },
        {
          heading: 'Nuestra propiedad intelectual',
          body: 'La plataforma Sol Jewelry Suite, su software, diseño, documentación y marca pertenecen a Rodriguez Multi Service LLC. No puede copiarla, revenderla, hacerle ingeniería inversa ni usarla para crear un producto competidor.',
        },
        {
          heading: 'Suspensión',
          body: 'Podemos suspender o terminar el acceso si una cuenta incumple estos términos o la ley, pone en riesgo a otras tiendas o a la plataforma, o deja un saldo sin pagar. Cuando sea posible, le avisaremos antes.',
        },
        {
          heading: 'Disponibilidad, exención y límite de responsabilidad',
          body: 'Sol Jewelry Suite se ofrece “tal cual” y “según disponibilidad”. El mantenimiento, las fallas de proveedores y hechos fuera de nuestro control pueden interrumpirlo. En la medida máxima que permita la ley, no somos responsables por daños indirectos, incidentales o consecuentes, ganancias perdidas ni datos perdidos, y nuestra responsabilidad total se limita a lo que usted nos pagó en los doce meses anteriores al reclamo.',
        },
        {
          heading: 'Ley aplicable',
          body: 'Estos términos se rigen por las leyes del Estado de Florida. Las disputas se resuelven en los tribunales estatales o federales del condado de Hillsborough, Florida.',
        },
        {
          heading: 'Cambios a estos términos',
          body: 'Podemos actualizar estos términos. La fecha al inicio de esta página indica la versión vigente. Si un cambio es importante, se lo diremos por correo o dentro de la aplicación. Seguir usando Sol Jewelry Suite después de un cambio significa que lo acepta.',
        },
      ],
    },
    privacy: {
      title: 'Política de privacidad',
      intro:
        'Esta política explica qué información guarda Sol Jewelry Suite, para qué y quién puede verla. Su tienda decide qué registra sobre sus clientes; nosotros procesamos esa información en nombre de su tienda.',
      sections: [
        {
          heading: 'Los datos de su tienda son de su tienda',
          body: 'No vendemos ni alquilamos sus datos, no los usamos para publicidad y no los usamos para entrenar modelos de IA. No creamos perfiles de sus clientes entre tiendas.',
        },
        {
          heading: 'Qué guardamos',
          body: '- Lo que ingresa su personal: ajustes de la tienda, clientes (incluidos los datos e imágenes de identificación que la ley exige para empeños y compras), tickets de empeño, compras, reparaciones, ventas, apartados, inventario, fotos, firmas y mensajes.\n- Datos de cuenta de su personal: nombre, correo, rol, idioma.\n- Registros técnicos que guarda cualquier servicio web: horas de acceso, dirección IP, navegador y un registro de cambios, usados para seguridad y soporte.\n- Identificadores de facturación de Stripe. Los números de tarjeta nunca llegan a nuestros servidores.',
        },
        {
          heading: 'Datos de mercado',
          body: 'Salvo que una tienda lo desactive (Ajustes), Sol Jewelry Suite agrega los precios de sus empeños, compras y ventas a un índice de mercado anónimo. Solo se muestran totales entre tiendas, y solo al operador de Sol Jewelry Suite; nunca se nombra a ninguna tienda, cliente ni empleado.',
        },
        {
          heading: 'Quién puede verlos',
          body: '- El personal de su tienda, según su rol. Los datos de cada tienda están separados en la base de datos.\n- Nuestro personal, solo para darle soporte o mantener la plataforma funcionando. Los cambios quedan registrados.\n- Otras tiendas: nunca.\n- Las autoridades, cuando su tienda envía un reporte (por ejemplo a LeadsOnline) o cuando la ley lo exige.',
        },
        {
          heading: 'Proveedores de servicio',
          body: 'Usamos estos proveedores, cada uno solo para su función: Supabase (base de datos y archivos, Estados Unidos), Vercel (alojamiento), Stripe (pagos), Resend (correo), Twilio (mensajes de texto y WhatsApp), Anthropic y OpenAI (solo cuando un dependiente usa una función de IA, para leer una foto o una grabación) y LeadsOnline (los reportes a la policía que envía su tienda).',
        },
        {
          heading: 'Seguridad',
          body: 'Los datos se cifran en tránsito y en reposo. Los archivos como imágenes de identificación y fotos son privados y solo se abren con enlaces de corta duración. Ningún sistema es perfectamente seguro; si sabemos de una filtración de datos de una tienda, se lo diremos de inmediato.',
        },
        {
          heading: 'Cuánto tiempo los guardamos',
          body: 'Los registros de su tienda se guardan mientras su cuenta esté activa y durante el tiempo que la ley exija conservarlos (en Florida, los registros de empeños y compras por lo menos tres años después de la transacción). Una tienda puede activar el borrado automático de los archivos de identificación de un cliente eliminado una vez vencido el período de retención.',
        },
        {
          heading: 'Mensajes de texto y correos a clientes',
          body: 'Sol Jewelry Suite envía a un cliente un mensaje de texto o de WhatsApp solo después de que la tienda registra el consentimiento de ese cliente. El cliente puede responder STOP en cualquier momento; los correos incluyen un enlace para darse de baja.',
        },
        {
          heading: 'Sus opciones y derechos',
          body: 'Puede pedirnos una copia de los datos de su tienda, corregirlos o borrarlos cuando la ley ya no exija conservarlos. Un cliente de una tienda que quiera ver, corregir o borrar su información debe pedírselo a la tienda; nosotros ayudaremos a la tienda a responder. Es posible que necesitemos confirmar quién hace la solicitud antes de actuar.',
        },
        {
          heading: 'Cambios a esta política',
          body: 'Podemos actualizar esta política. La fecha al inicio de esta página indica la versión vigente; avisaremos a las tiendas de los cambios importantes.',
        },
      ],
    },
  },
}

function mergeDoc(def: LegalDoc, raw: unknown): LegalDoc {
  const parsed = docSchema.safeParse(raw)
  if (!parsed.success) return def
  const sections = parsed.data.sections.filter((s) => s.heading || s.body)
  return {
    title: parsed.data.title || def.title,
    intro: parsed.data.intro,
    sections: sections.length ? sections : def.sections,
  }
}

/** Stored content over the defaults, per language and document. */
export function legalFromStored(raw: unknown): LegalContent {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, Record<string, unknown> | undefined>) : {}
  const out = {} as LegalContent
  for (const lang of ['en', 'es'] as const) {
    out[lang] = {
      terms: mergeDoc(DEFAULT_LEGAL_CONTENT[lang].terms, obj[lang]?.terms),
      privacy: mergeDoc(DEFAULT_LEGAL_CONTENT[lang].privacy, obj[lang]?.privacy),
    }
  }
  return out
}

export type LegalBlock = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] }

/** A section body as paragraphs and bullet lists ("- " / "• " lines). */
export function legalBlocks(body: string): LegalBlock[] {
  const blocks: LegalBlock[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', text: para.join(' ') })
    para = []
  }
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) {
      flush()
      continue
    }
    const bullet = /^[-•]\s+(.*)$/.exec(line)
    if (bullet) {
      flush()
      const last = blocks[blocks.length - 1]
      if (last && last.kind === 'ul') last.items.push(bullet[1]!)
      else blocks.push({ kind: 'ul', items: [bullet[1]!] })
      continue
    }
    para.push(line)
  }
  flush()
  return blocks
}
