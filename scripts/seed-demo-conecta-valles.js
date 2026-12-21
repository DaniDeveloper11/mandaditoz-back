'use strict';

/**
 * Datos DEMO para que /conecta-valles no se vea vacía: 4 usuarios dueños,
 * 10 negocios (Etzatlán y San Juanito) adheridos a Conecta Valles,
 * 4 atractivos y 3 eventos.
 *
 * TODO ES FICTICIO y se borra con --rollback:
 *   - negocios: tag `datos-demo`
 *   - usuarios: correo demo.cv.*@example.com
 *   - atractivos/eventos: slugs listados aquí abajo
 *   - archivos: nombre que empieza con `demo-cv-`
 * Teléfonos con prefijo 0000 tras la lada (no existen en México).
 *
 * Las imágenes se suben por HTTP a `API_BASE/upload` (el rol Public tiene
 * permiso), porque el proveedor de uploads es el disco del contenedor: subirlas
 * desde este proceso las dejaría en esta máquina. Los registros se escriben
 * con Strapi conectado a la BD de destino.
 *
 * Uso desde backend/ (ver el wrapper con las variables en la sesión):
 *   node scripts/seed-demo-conecta-valles.js --dry-run
 *   node scripts/seed-demo-conecta-valles.js
 *   node scripts/seed-demo-conecta-valles.js --rollback
 */

// Las columnas datetime de Strapi son `timestamp without time zone` y `pg`
// las escribe en la hora LOCAL del proceso: corriendo desde una Mac en hora de
// México todo quedaba 6 h antes en prod (que corre en UTC).
process.env.TZ = 'UTC';

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const ROLLBACK = args.includes('--rollback');
const API_BASE = process.env.DEMO_API_BASE;
const LOGOS_DIR = process.env.DEMO_LOGOS_DIR;
const TAG_SLUG = 'datos-demo';
const INITIATIVE_SLUG = 'conecta-valles';

if (!API_BASE || !LOGOS_DIR) {
  console.error('Faltan DEMO_API_BASE y DEMO_LOGOS_DIR');
  process.exit(1);
}

// Fecha local de Jalisco (UTC-6, sin horario de verano) a `dias` de hoy.
function enDias(dias, hora, minuto = 0) {
  const hoyMx = new Date(Date.now() - 6 * 3600e3);
  const d = new Date(Date.UTC(hoyMx.getUTCFullYear(), hoyMx.getUTCMonth(), hoyMx.getUTCDate() + dias, hora + 6, minuto)); // hora local de Jalisco → UTC
  return d.toISOString();
}

const USERS = [
  { key: 'u1', username: 'demo.cv.mariana', email: 'demo.cv.mariana@example.com' },
  { key: 'u2', username: 'demo.cv.ramiro', email: 'demo.cv.ramiro@example.com' },
  { key: 'u3', username: 'demo.cv.lupita', email: 'demo.cv.lupita@example.com' },
  { key: 'u4', username: 'demo.cv.esteban', email: 'demo.cv.esteban@example.com' },
];

const BUSINESSES = [
  { slug: 'tacos-el-guero-de-la-plaza', name: 'Tacos El Güero de la Plaza', cat: 'tacos', city: 'etzatlan', owner: 'u1',
    lat: 20.7672, lng: -104.0815, street: 'Portal Hidalgo', num: '12', hours: 'Martes a domingo de 19:00 a 00:00',
    short: 'Tacos al pastor y de suadero frente a la plaza principal.',
    desc: 'Taquería familiar con trompo al carbón, salsas de molcajete y tortillas hechas a mano. Los fines de semana hay birria de res por la mañana.',
    q: 'tacos' },
  { slug: 'panaderia-la-espiga-dorada', name: 'Panadería La Espiga Dorada', cat: 'panaderias', city: 'etzatlan', owner: 'u1',
    lat: 20.7659, lng: -104.0838, street: 'Calle Morelos', num: '48', hours: 'Lunes a sábado de 7:00 a 21:00; domingo de 7:00 a 14:00',
    short: 'Pan de horno de leña, conchas, birotes y rosca por encargo.',
    desc: 'Pan dulce y salado horneado todos los días en horno de leña. En diciembre preparamos roscas y buñuelos por encargo.',
    q: 'bakery' },
  { slug: 'cafe-ocho-barrios', name: 'Café Ocho Barrios', cat: 'cafe', city: 'etzatlan', owner: 'u2',
    lat: 20.7681, lng: -104.0826, street: 'Calle Juárez', num: '7', hours: 'Todos los días de 8:00 a 22:00',
    short: 'Café de olla, métodos de especialidad y postres caseros.',
    desc: 'Cafetería pequeña con granos de productores de Jalisco y Nayarit, desayunos ligeros y pastel del día. Hay mesas en el patio y wifi.',
    q: 'coffee' },
  { slug: 'cabanas-sierra-de-ameca', name: 'Cabañas Sierra de Ameca', cat: 'cabanas', city: 'etzatlan', owner: 'u2',
    lat: 20.7512, lng: -104.0991, street: 'Camino a La Mazata', num: 'km 3', hours: 'Recepción de 9:00 a 20:00',
    short: 'Cabañas con chimenea entre encinos, a 10 minutos del centro.',
    desc: 'Seis cabañas para 2 a 6 personas con cocina equipada, chimenea y asador. Senderos para caminar y vista al valle.',
    q: 'cabin' },
  { slug: 'balneario-agua-tibia', name: 'Balneario Agua Tibia', cat: 'balneario', city: 'etzatlan', owner: 'u3',
    lat: 20.7801, lng: -104.0702, street: 'Carretera Etzatlán–San Marcos', num: 'km 5', hours: 'Viernes a domingo de 9:00 a 18:00',
    short: 'Albercas de agua termal, chapoteadero y área de asadores.',
    desc: 'Balneario familiar con tres albercas de agua tibia, toboganes para niños, palapas y renta de asadores.',
    q: 'pool' },
  { slug: 'floreria-jacaranda', name: 'Florería Jacaranda', cat: 'florerias', city: 'etzatlan', owner: 'u3',
    lat: 20.7664, lng: -104.0849, street: 'Calle Hidalgo', num: '103', hours: 'Lunes a sábado de 9:00 a 20:00',
    short: 'Arreglos florales, ramos y decoración para eventos.',
    desc: 'Arreglos para cumpleaños, bodas, XV años y servicios funerarios. Entregas a domicilio en Etzatlán y San Juanito.',
    q: 'flowers' },
  { slug: 'birria-dona-chayo', name: 'Birria Doña Chayo', cat: 'birria', city: 'san-juanito', owner: 'u4',
    lat: 20.7998, lng: -104.0102, street: 'Calle Independencia', num: '22', hours: 'Sábado y domingo de 8:00 a 15:00',
    short: 'Birria de chivo tatemada al estilo de los Valles.',
    desc: 'Birria de chivo en caldo o dorada, con tortillas de comal y consomé. Se vende por kilo para llevar.',
    q: 'stew' },
  { slug: 'artesanias-barro-vivo', name: 'Artesanías Barro Vivo', cat: 'artesanias', city: 'san-juanito', owner: 'u4',
    lat: 20.8011, lng: -104.0121, street: 'Calle Allende', num: '5', hours: 'Lunes a sábado de 10:00 a 19:00',
    short: 'Barro, cestería y textiles hechos por artesanos de la región.',
    desc: 'Taller y tienda de piezas de barro bruñido, cestería de carrizo y textiles bordados. Se hacen pedidos para regalo.',
    q: 'pottery' },
  { slug: 'hotel-posada-del-valle', name: 'Hotel Posada del Valle', cat: 'hotel', city: 'san-juanito', owner: 'u4',
    lat: 20.7989, lng: -104.0089, street: 'Calle Hidalgo', num: '60', hours: 'Recepción las 24 horas',
    short: 'Hotel de 14 habitaciones a una cuadra del templo.',
    desc: 'Habitaciones sencillas y dobles con baño propio, estacionamiento y desayuno incluido los fines de semana.',
    q: 'hotel' },
  { slug: 'mariscos-la-presa', name: 'Mariscos La Presa', cat: 'mariscos', city: 'san-juanito', owner: 'u1',
    lat: 20.8032, lng: -104.0153, street: 'Carretera a Antonio Escobedo', num: 's/n', hours: 'Todos los días de 11:00 a 19:00',
    short: 'Ceviches, aguachiles y pescado zarandeado.',
    desc: 'Mariscos frescos, cocteles y pescado a la leña con vista a la presa. Hay música en vivo los domingos.',
    q: 'seafood' },
];

const ATTRACTIONS = [
  { slug: 'mirador-cerro-del-tecolote', name: 'Mirador Cerro del Tecolote', city: 'etzatlan', order: 1, lat: 20.7745, lng: -104.0921,
    address: 'Subida por la calle Ocampo, 20 min a pie',
    summary: 'El mejor atardecer sobre el valle de Etzatlán.',
    desc: 'Un sendero corto y empedrado lleva a la cima, desde donde se ve todo el valle y la laguna. Lleva agua y sube una hora antes de que se meta el sol.' },
  { slug: 'plaza-principal-de-etzatlan', name: 'Plaza Principal de Etzatlán', city: 'etzatlan', order: 2, lat: 20.7669, lng: -104.0829,
    address: 'Centro de Etzatlán',
    summary: 'Kiosco, portales y nieves de garrafa.',
    desc: 'El corazón del pueblo: kiosco, portales con fondas, el templo y los puestos de nieve. Los domingos hay serenata.' },
  { slug: 'andador-del-rio-san-juanito', name: 'Andador del Río', city: 'san-juanito', order: 3, lat: 20.8020, lng: -104.0135,
    address: 'Orilla del río, a un costado del puente',
    summary: 'Caminata tranquila bajo sabinos centenarios.',
    desc: 'Un andador de un kilómetro junto al río, con bancas y sabinos. Ideal para ir con niños por la mañana.' },
  { slug: 'presa-de-san-juanito', name: 'Presa de San Juanito', city: 'san-juanito', order: 4, lat: 20.8085, lng: -104.0201,
    address: 'Camino de terracería al norte del pueblo',
    summary: 'Pesca, kayak y comida a la orilla del agua.',
    desc: 'Presa rodeada de cerros donde se puede pescar, rentar kayak los fines de semana y comer en las enramadas de la orilla.' },
];

const EVENTS = [
  { slug: 'mercadito-navideno-conecta-valles', title: 'Mercadito Navideño Conecta Valles', city: 'etzatlan', kind: 'evento',
    cat: 'feria', start: [6, 16], end: [7, 22], venue: 'Plaza Principal de Etzatlán',
    summary: 'Productores, artesanos y comida de Etzatlán y San Juanito en un solo lugar.',
    desc: 'Dos tardes con puestos de los negocios de Conecta Valles: pan, artesanías, flores, café y antojitos. Música en vivo desde las 18:00.',
    businesses: ['panaderia-la-espiga-dorada', 'artesanias-barro-vivo', 'floreria-jacaranda', 'cafe-ocho-barrios'] },
  { slug: 'posada-en-el-kiosco-etzatlan', title: 'Posada en el Kiosco', city: 'etzatlan', kind: 'evento',
    cat: 'cultural', start: [12, 19], end: [12, 22], venue: 'Kiosco de la plaza',
    summary: 'Piñatas, ponche y villancicos para toda la familia.',
    desc: 'Posada abierta con piñatas para los niños, ponche, buñuelos y coro de villancicos.',
    businesses: ['tacos-el-guero-de-la-plaza'] },
  { slug: 'paseo-en-kayak-presa-san-juanito', title: 'Paseo en kayak por la presa', city: 'san-juanito', kind: 'evento',
    cat: 'deportivo', start: [13, 8], end: [13, 12], venue: 'Presa de San Juanito',
    summary: 'Recorrido guiado en kayak para principiantes.',
    desc: 'Salida guiada de dos horas con equipo incluido. Cupo limitado; después, almuerzo en la orilla.',
    businesses: ['mariscos-la-presa'] },
];

async function bajar(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`descarga ${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Sube (o reutiliza por nombre) un archivo a la Media Library de destino. */
async function subir(strapi, name, getBuffer, mime) {
  const prev = await strapi.db.query('plugin::upload.file').findOne({ where: { name } });
  if (prev) return prev.id;
  if (DRY) return null;
  const buf = await getBuffer();
  const fd = new FormData();
  fd.append('files', new Blob([buf], { type: mime }), name);
  const r = await fetch(`${API_BASE}/upload`, { method: 'POST', body: fd });
  if (!r.ok) throw new Error(`upload ${name}: ${r.status} ${await r.text()}`);
  const [file] = await r.json();
  return file.id;
}

const foto = (seed, w = 1200, h = 800) => () => bajar(`https://picsum.photos/seed/${seed}/${w}/${h}.jpg`);

async function rollback(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const negocios = await docs('api::business.business').findMany({
    filters: { tags: { slug: TAG_SLUG } }, fields: ['id', 'documentId', 'slug'], limit: 500,
  });
  const ids = negocios.map((n) => n.id);
  console.log(`negocios demo: ${negocios.length}`);
  if (!DRY && ids.length) {
    const mems = await docs('api::initiative-membership.initiative-membership').findMany({
      filters: { business: { id: { $in: ids } } }, fields: ['documentId'], limit: 500,
    });
    for (const m of mems) await docs('api::initiative-membership.initiative-membership').delete({ documentId: m.documentId });
    const fotos = await docs('api::photo.photo').findMany({ filters: { business: { id: { $in: ids } } }, fields: ['documentId'], limit: 1000 });
    for (const f of fotos) await docs('api::photo.photo').delete({ documentId: f.documentId });
    for (const n of negocios) await docs('api::business.business').delete({ documentId: n.documentId });
    console.log(`  borradas ${mems.length} adhesiones, ${fotos.length} fotos, ${negocios.length} negocios`);
  }
  for (const [uid, lista] of [['api::attraction.attraction', ATTRACTIONS], ['api::city-post.city-post', EVENTS]]) {
    const rows = await docs(uid).findMany({ filters: { slug: { $in: lista.map((x) => x.slug) } }, fields: ['documentId'], limit: 100 });
    console.log(`${uid}: ${rows.length}`);
    if (!DRY) for (const r of rows) await docs(uid).delete({ documentId: r.documentId });
  }
  const users = await strapi.db.query('plugin::users-permissions.user').findMany({ where: { email: { $in: USERS.map((u) => u.email) } } });
  console.log(`usuarios demo: ${users.length}`);
  if (!DRY) for (const u of users) await strapi.db.query('plugin::users-permissions.user').delete({ where: { id: u.id } });
  const files = await strapi.db.query('plugin::upload.file').findMany({ where: { name: { $startsWith: 'demo-cv-' } } });
  console.log(`archivos demo: ${files.length}`);
  if (!DRY) for (const f of files) {
    try { await strapi.plugin('upload').service('upload').remove(f); }
    catch { await strapi.db.query('plugin::upload.file').delete({ where: { id: f.id } }); }
  }
  // Los binarios viven en el disco del contenedor de prod; los registros ya no
  // apuntan a ellos y se pierden en el siguiente redeploy.
  const tag = await docs('api::tag.tag').findFirst({ filters: { slug: TAG_SLUG } });
  if (tag && !DRY) await docs('api::tag.tag').delete({ documentId: tag.documentId });
  console.log(DRY ? '(dry-run: nada borrado)' : '✅ rollback terminado');
}

async function seed(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const one = async (uid, filters, fields = ['id', 'documentId']) =>
    (await docs(uid).findMany({ filters, fields, limit: 1 }))[0];

  const initiative = await one('api::initiative.initiative', { slug: INITIATIVE_SLUG });
  if (!initiative) throw new Error('No existe la iniciativa conecta-valles');

  const cities = {};
  for (const s of ['etzatlan', 'san-juanito']) {
    cities[s] = await one('api::city.city', { slug: s });
    if (!cities[s]) throw new Error(`No existe la ciudad ${s}`);
  }
  const cats = {};
  for (const b of BUSINESSES) {
    cats[b.cat] = cats[b.cat] ?? await one('api::category.category', { slug: b.cat });
    if (!cats[b.cat]) throw new Error(`No existe la categoría ${b.cat}`);
  }

  let tag = await one('api::tag.tag', { slug: TAG_SLUG });
  if (!tag && !DRY) {
    tag = await docs('api::tag.tag').create({ data: { name: 'Datos demo', slug: TAG_SLUG, isActive: false, description: 'Registros ficticios; borrar con seed-demo-conecta-valles.js --rollback' } });
  }

  // Usuarios dueños
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'businessowner' } });
  if (!role) throw new Error('No existe el rol BusinessOwner');
  const users = {};
  for (const u of USERS) {
    let row = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { email: u.email } });
    if (!row && !DRY) {
      row = await strapi.plugin('users-permissions').service('user').add({
        username: u.username, email: u.email.toLowerCase(), provider: 'local',
        password: require('crypto').randomBytes(24).toString('base64url'),
        confirmed: true, blocked: false, role: role.id,
      });
    }
    users[u.key] = row;
    console.log(`usuario ${u.email}: ${row ? 'ok' : '(se crearía)'}`);
  }

  // Negocios
  const negocios = {};
  let n = 0;
  for (const b of BUSINESSES) {
    n++;
    const existente = await one('api::business.business', { slug: b.slug });
    if (existente) { negocios[b.slug] = existente; console.log(`negocio ${b.slug}: ya existe`); continue; }
    if (DRY) { console.log(`negocio ${b.slug}: (se crearía)`); continue; }
    const logo = await subir(strapi, `demo-cv-logo-${b.slug}.png`, async () => fs.readFileSync(path.join(LOGOS_DIR, `demo-cv-logo-${b.slug}.png`)), 'image/png');
    const cover = await subir(strapi, `demo-cv-cover-${b.slug}.jpg`, foto(`cv-${b.q}-cover-${n}`, 1600, 900), 'image/jpeg');
    const creado = await docs('api::business.business').create({
      data: {
        name: b.name, slug: b.slug, shortDescription: b.short, description: b.desc,
        category: cats[b.cat].documentId, tags: [tag.documentId], city: cities[b.city].documentId,
        phones: [{ number: `33 0000 01${String(n).padStart(2, '0')}`, label: 'mobile', hasWhatsapp: true, isPrimary: true }],
        address: { street: b.street, exteriorNumber: b.num },
        geo: { lat: b.lat, lng: b.lng },
        hoursText: b.hours, businessStatus: 'published', ownershipStatus: 'claimed',
        owner: users[b.owner].id, createdByAdmin: true, logo, coverPhoto: cover,
      },
    });
    for (let i = 1; i <= 3; i++) {
      const file = await subir(strapi, `demo-cv-foto-${b.slug}-${i}.jpg`, foto(`cv-${b.q}-${n}-${i}`), 'image/jpeg');
      await docs('api::photo.photo').create({ data: { business: creado.documentId, file, order: i, isApproved: true, photoStatus: 'approved' } });
    }
    negocios[b.slug] = creado;
    console.log(`negocio ${b.slug}: creado`);
  }

  // Adhesiones activas
  for (const b of BUSINESSES) {
    const neg = negocios[b.slug];
    if (!neg) continue;
    const ya = await one('api::initiative-membership.initiative-membership', { business: { id: neg.id }, initiative: { id: initiative.id } });
    if (ya) continue;
    if (DRY) continue;
    await docs('api::initiative-membership.initiative-membership').create({
      data: {
        business: neg.documentId, initiative: initiative.documentId, membershipStatus: 'active',
        enrollmentSource: 'admin', consentMethod: 'presencial', consentAt: new Date().toISOString(),
        consentContact: 'datos-demo', consentNotes: 'Registro ficticio (datos-demo).',
      },
    });
  }
  console.log('adhesiones: ok');

  // Atractivos
  for (const a of ATTRACTIONS) {
    if (await one('api::attraction.attraction', { slug: a.slug })) { console.log(`atractivo ${a.slug}: ya existe`); continue; }
    if (DRY) { console.log(`atractivo ${a.slug}: (se crearía)`); continue; }
    const photos = [];
    for (let i = 1; i <= 2; i++) photos.push(await subir(strapi, `demo-cv-atractivo-${a.slug}-${i}.jpg`, foto(`cv-atr-${a.slug}-${i}`, 1600, 1000), 'image/jpeg'));
    await docs('api::attraction.attraction').create({
      data: {
        name: a.name, slug: a.slug, summary: a.summary, description: a.desc, photos,
        city: cities[a.city].documentId, initiatives: [initiative.documentId],
        geo: { lat: a.lat, lng: a.lng }, addressText: a.address, featuredOrder: a.order, attractionStatus: 'published',
      },
    });
    console.log(`atractivo ${a.slug}: creado`);
  }

  // Eventos
  for (const e of EVENTS) {
    if (await one('api::city-post.city-post', { slug: e.slug })) { console.log(`evento ${e.slug}: ya existe`); continue; }
    if (DRY) { console.log(`evento ${e.slug}: (se crearía)`); continue; }
    const cover = await subir(strapi, `demo-cv-evento-${e.slug}.jpg`, foto(`cv-evt-${e.slug}`, 1600, 900), 'image/jpeg');
    await docs('api::city-post.city-post').create({
      data: {
        title: e.title, slug: e.slug, kind: e.kind, eventCategory: e.cat, summary: e.summary, description: e.desc,
        coverImage: cover, startAt: enDias(...e.start), endAt: enDias(...e.end), venueName: e.venue,
        organizerName: 'Conecta Valles', city: cities[e.city].documentId, postStatus: 'published',
        businesses: e.businesses.map((s) => negocios[s]?.documentId).filter(Boolean),
      },
    });
    console.log(`evento ${e.slug}: creado`);
  }
  console.log(DRY ? '(dry-run: nada escrito)' : '✅ siembra terminada');
}

(async () => {
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  const appContext = await compileStrapi({ appDir: path.resolve(__dirname, '..'), distDir: path.resolve(__dirname, '..', 'dist') });
  const app = createStrapi(appContext);
  // Este proceso no debe correr los cron del servidor contra la BD de destino.
  app.config.set('server.cron.enabled', false);
  const strapi = await app.load();
  try {
    console.log(`BD: ${strapi.db.connection.client.config.connection.host ?? '(url)'}  API: ${API_BASE}  ${DRY ? 'DRY-RUN' : ''}`);
    if (ROLLBACK) await rollback(strapi); else await seed(strapi);
  } catch (err) {
    console.error('❌', err.message);
    process.exitCode = 1;
  } finally {
    await strapi.destroy();
  }
})();
