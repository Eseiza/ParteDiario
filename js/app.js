import { initializeApp } from "https://www.gstatic.com/firebasejs/10.11.0/firebase-app.js";
import {
    getFirestore, collection, addDoc, updateDoc, deleteDoc, arrayUnion, doc, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js";

// ══ CONFIG FIREBASE ══
const firebaseConfig = {
  apiKey: "AIzaSyAmSTEfzcgGx-NbT_FCBDvECuNl0A2jbeY",
  authDomain: "partediarioromero.firebaseapp.com",
  databaseURL: "https://partediarioromero-default-rtdb.firebaseio.com",
  projectId: "partediarioromero",
  storageBucket: "partediarioromero.firebasestorage.app",
  messagingSenderId: "146566530037",
  appId: "1:146566530037:web:143b76fe54a9db05c1d6bc",
  measurementId: "G-REXHZQ7TXY"
};

const app = initializeApp(firebaseConfig);
const db  = getFirestore(app);

const COL_PARTES    = "partes";
const COL_NOVEDADES = "novedades";
const COL_INFORMES  = "informes";
const COL_ORDENES   = "ordenesTrabajo";

// ══ USUARIOS ══
const USERS = {
    "mtto":       { password: "mtto12345",  role: "mantenimiento", nombre: "mtto" },
    "Guillermo":       { password: "Guille1234",  role: "mantenimiento", nombre: "Guillermo" },
    "Javier":       { password: "mtto12345",  role: "mantenimiento", roles: ["mantenimiento", "visualizador"], nombre: "Speroni" },
    "Joaquin":       { password: "mttoRomero",  role: "mantenimiento", nombre: "Girard" },
    "Manuel":       { password: "mttoRomero",  role: "mantenimiento", nombre: "Vidal" },
    "Matias":       { password: "mttoRomero",  role: "mantenimiento", nombre: "Liway" },
    "Mateo":       { password: "mttoRomero",  role: "mantenimiento", nombre: "Piedra" },
    "Ignacio":       { password: "mttoRomero",  role: "mantenimiento", nombre: "Ledesma" },
    "JuanManuel":       { password: "mttoRomero",  role: "mantenimiento", nombre: "Cappelletti" },
    "supervisor1": { password: "super123", role: "supervisor",    nombre: "Supervisor" },
    "admin":       { password: "admin123",      role: "visualizador",  nombre: "Admin" }
};

// Usuarios (login) que además del autor pueden editar cualquier parte
const EDIT_PRIVILEGED_USERS = ["mtto", "Javier", "admin"];

// Puede editar el parte "p" quien lo cargó, o alguno de los usuarios con
// permiso ampliado (mtto, Javier, admin), siempre que no esté completado.
function puedeEditarParte(p) {
    return !!p
        && (p.usuario === state.currentUser || EDIT_PRIVILEGED_USERS.includes(state.username))
        && p.estado !== 'completado';
}

const state = {
    role: null,
    currentUser: '',
    username: '',
    partes: [],
    partesFiltrados: [],
    novedades: [],
    informes: [],
    informesFiltrados: [],
    turnoActivo:  null,
    estadoActivo: null,
    supTurno:     null,
    supTipo:      null,
    alcanceHistorial: 'grupo', // 'grupo' | 'individual' | 'todos' — a qué registros accede mantenimiento en su historial
    unsub:    null,
    unsubNov: null,
    unsubInformes: null
};

// ══ GRUPOS DE MANTENIMIENTO ══
// Se agrupa por el campo "nombre" (el que efectivamente se guarda como "usuario"
// en cada registro), no por el usuario de login.
// Grupo 1: Ignacio (Ledesma) y Manuel (Vidal)
// Grupo 2: JuanManuel (Cappelletti) y Mateo (Piedra)
// Grupo 3: Joaquin (Girard) y Matias (Liway)
// Grupo 4: Javier (Speroni), solo
const GROUPS = {
    "Ledesma":     ["Ledesma", "Vidal"],
    "Vidal":       ["Ledesma", "Vidal"],
    "Cappelletti": ["Cappelletti", "Piedra"],
    "Piedra":      ["Cappelletti", "Piedra"],
    "Girard":      ["Girard", "Liway"],
    "Liway":       ["Girard", "Liway"],
    "Speroni":     ["Speroni"]
};

// Nombre completo de cada integrante (para poder buscar escribiendo)
const NOMBRES_COMPLETOS = {
    "Ledesma":     "Ignacio Ledesma",
    "Vidal":       "Manuel Vidal",
    "Cappelletti": "Juan Manuel Cappelletti",
    "Piedra":      "Mateo Piedra",
    "Girard":      "Joaquin Girard",
    "Liway":       "Matias Liway",
    "Speroni":     "Javier Speroni"
};

const _norm = t => (t || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// ¿Lo cargó la persona que se está escribiendo? Busca en el nombre, el nombre completo y el usuario de login.
function coincidePersona(nombre, texto) {
    const t = _norm(texto);
    if (!t) return true;
    const logins = Object.keys(USERS).filter(k => USERS[k].nombre === nombre);
    const alias = [nombre, NOMBRES_COMPLETOS[nombre], ...logins];
    return alias.some(a => _norm(a).includes(t));
}

function valorPersona(id) {
    return document.getElementById(id)?.value || '';
}

// Todos los "nombre" (los que se guardan en cada registro como "usuario") del equipo de mantenimiento
const ALL_MTTO_NOMBRES = Object.values(USERS).filter(u => u.role === 'mantenimiento').map(u => u.nombre);

// Usuarios que puede ver el usuario actual en su historial (él mismo + compañero de grupo).
// Si no pertenece a ningún grupo definido, solo ve lo propio.
function usuariosVisibles() {
    return GROUPS[state.currentUser] || [state.currentUser];
}

// Según el alcance elegido en el select de historial (grupo / individual / todos),
// devuelve la lista de "nombre" a mostrar, o null si no hay que filtrar (todos).
function usuariosSegunAlcance() {
    if (state.alcanceHistorial === 'individual') return [state.currentUser];
    if (state.alcanceHistorial === 'todos') return null;
    return usuariosVisibles(); // 'grupo' (default)
}

// Equipos de mantenimiento para filtrar en el panel de admin (mtto1 / mtto2 / mtto3 / mtto4)
const TEAMS = {
    mtto1: ["Ledesma", "Vidal"],        // Grupo 1: Ignacio y Manuel
    mtto2: ["Cappelletti", "Piedra"],   // Grupo 2: JuanManuel y Mateo
    mtto3: ["Girard", "Liway"],         // Grupo 3: Joaquin y Matias
    mtto4: ["Speroni"]                  // Grupo 4: Javier
};
const TEAM_LABELS = { mtto1: "Ledesma-Vidal", mtto2: "Cappelletti-Piedra", mtto3: "Girard-Liway", mtto4: "Speroni" };

function equipoDe(nombre) {
    for (const key in TEAMS) {
        if (TEAMS[key].includes(nombre)) return TEAM_LABELS[key];
    }
    return null;
}

// Hora en que se cargó el registro (sale del timestamp guardado al crearlo)
function horaCarga(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
}
function fechaHoraCarga(o) {
    const h = horaCarga(o.timestamp);
    return h ? `${o.fechaCorta} ${h} hs` : o.fechaCorta;
}

// ══ FECHA ══
const fechaHoy = new Date().toLocaleDateString('es-AR', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
['fecha-actual', 'fecha-sup'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = fechaHoy;
});

// ══ LOGIN ══
document.getElementById('login-role').addEventListener('change', (e) => {
    state.role = e.target.value;
});

// Select de alcance en el historial de mantenimiento (grupo / individual / todos)
document.getElementById('historial-alcance')?.addEventListener('change', (e) => {
    state.alcanceHistorial = e.target.value;
    renderPartes();
    renderInformes();
});

// Escribir un nombre para ver lo que cargó cada uno (historial de mtto y vista de Javier)
['historial-persona', 'mtto-todos-persona'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => {
        renderPartes();
        renderInformes();
    });
});

// Roles con los que puede entrar un usuario (Javier: mantenimiento y visualizador)
function rolesDe(user) {
    return user.roles || [user.role];
}

function cortarSuscripcionesDeVista() {
    ['unsub', 'unsubNov', 'unsubInformes'].forEach(k => {
        if (typeof state[k] === 'function') state[k]();
        state[k] = null;
    });
}

// Muestra la pantalla del rol indicado y arranca sus suscripciones.
// También se usa para cambiar de vista sin cerrar sesión.
function entrarVista(role, user, username) {
    cortarSuscripcionesDeVista();
    state.role = role;
    state.currentUser = user.nombre;
    state.username = username;
    ['screen-login', 'screen-carga', 'screen-supervisor', 'screen-vis']
        .forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });

    const puedeCambiar = rolesDe(user).length > 1;

    if (role === 'mantenimiento') {
        document.getElementById('screen-carga').style.display = 'block';
        document.getElementById('carga-nombre').textContent = user.nombre;
        if (state.username === 'Javier') {
            const navTodos = document.getElementById('nav-mtto-todos');
            if (navTodos) navTodos.classList.remove('hidden-tab');
        }
        const btn = document.getElementById('btn-vista-visualizador');
        if (btn) btn.style.display = puedeCambiar ? '' : 'none';
        suscribirPartes();
        suscribirInformes();
        suscribirNovedadesMtto();

    } else if (role === 'supervisor') {
        document.getElementById('screen-supervisor').style.display = 'block';
        document.getElementById('sup-nombre').textContent = user.nombre;
        suscribirNovedadesSup();
        suscribirInformes();

    } else {
        document.getElementById('screen-vis').style.display = 'block';
        document.getElementById('vis-nombre').textContent = user.nombre;
        const btn = document.getElementById('btn-vista-mantenimiento');
        if (btn) btn.style.display = puedeCambiar ? '' : 'none';
        suscribirPartes();
        suscribirNovedadesVis();
        suscribirInformes();
        // Admin también puede consultar el Registro OT, pero no cargar/editar OTs.
        const navAdminOT = document.getElementById('nav-admin-ot');
        if (navAdminOT) navAdminOT.classList.remove('hidden-tab');
        suscribirRegistroOT();
        plSuscribir();
    }
    window.scrollTo(0, 0);
}

document.getElementById('login-btn').addEventListener('click', () => {
    const username = document.getElementById('login-user').value.trim();
    const pass     = document.getElementById('login-pass').value.trim();
    const user     = USERS[username];

    if (!user || user.password !== pass || !rolesDe(user).includes(state.role)) {
        showToast('Acceso denegado', true); return;
    }
    entrarVista(state.role, user, username);
});

// Botón del perfil para pasar de una vista a la otra (solo usuarios con más de un rol)
window.cambiarVista = (role) => {
    const user = USERS[state.username];
    if (!user || !rolesDe(user).includes(role) || state.role === role) return;
    entrarVista(role, user, state.username);
};

// ══ FIRESTORE: PARTES ══
function suscribirPartes() {
    const q = query(collection(db, COL_PARTES), orderBy('timestamp', 'desc'));
    state.unsub = onSnapshot(q, snap => {
        state.partes = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
        state.partesFiltrados = [...state.partes];
        renderPartes();
        actualizarKpis();
        renderSidebar();
        renderCharts();
    });
}

// ══ FIRESTORE: NOVEDADES (supervisor) ══
function suscribirNovedadesSup() {
    const q = query(collection(db, COL_NOVEDADES), orderBy('timestamp', 'desc'));
    state.unsubNov = onSnapshot(q, snap => {
        state.novedades = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
        renderHistorialSup();
    });
}

// ══ FIRESTORE: NOVEDADES (mantenimiento: puede comentar y actualizar estado) ══
function suscribirNovedadesMtto() {
    const q = query(collection(db, COL_NOVEDADES), orderBy('timestamp', 'desc'));
    state.unsubNov = onSnapshot(q, snap => {
        state.novedades = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
        renderNovedadesMtto();
        refrescarModalNovedad(); // si el modal está abierto, se actualiza en vivo
    });
}

// ══ FIRESTORE: NOVEDADES (visualizador) ══
function suscribirNovedadesVis() {
    const q = query(collection(db, COL_NOVEDADES), orderBy('timestamp', 'desc'));
    state.unsubNov = onSnapshot(q, snap => {
        state.novedades = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
        renderNovedadesVis();
        actualizarKpisNov();
        renderSidebar();
        renderCharts();
        refrescarModalNovedad();
    });
}

// ══ FIRESTORE: INFORMES (mantenimiento + supervisor + visualizador) ══
function suscribirInformes() {
    const q = query(collection(db, COL_INFORMES), orderBy('timestamp', 'desc'));
    state.unsubInformes = onSnapshot(q, snap => {
        state.informes = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
        state.informesFiltrados = [...state.informes];
        renderInformes();
    });
}

// ══ RENDER PARTES ══
function renderPartes() {
    const listCarga = document.getElementById('historial-carga-list');
    const listVis   = document.getElementById('partes-list');

    if (listCarga) {
        // Mantenimiento ve su historial según el alcance elegido (grupo / individual / todos)
        let visibles = state.partesFiltrados;
        if (state.role === 'mantenimiento') {
            const permitidos = usuariosSegunAlcance();
            visibles = permitidos
                ? state.partesFiltrados.filter(p => permitidos.includes(p.usuario))
                : state.partesFiltrados;
            const persona = valorPersona('historial-persona');
            if (persona) visibles = visibles.filter(p => coincidePersona(p.usuario, persona));
        }
        listCarga.innerHTML = buildPartesHtml(visibles);
    }
    if (listVis) listVis.innerHTML = buildPartesHtml(state.partesFiltrados);

    // Pestaña extra de Javier: todos los partes de mantenimiento, sin filtrar
    const listMttoTodos = document.getElementById('mtto-todos-partes-list');
    if (listMttoTodos) {
        const persona = valorPersona('mtto-todos-persona');
        listMttoTodos.innerHTML = buildPartesHtml(persona
            ? state.partesFiltrados.filter(p => coincidePersona(p.usuario, persona))
            : state.partesFiltrados);
    }
}

function buildPartesHtml(arr) {
    if (!arr.length) return emptyMsg('Sin registros.');
    const labels = {
        completado:    'COMPLETADO',
        pendiente:     'PENDIENTE',
        'en-proceso':  'EN PROCESO',
        'en-progreso': 'EN PROCESO'
    };
    return arr.map(p => {
        const puedeEditar = puedeEditarParte(p);
        return `
        <div class="parte-card estado-${p.estado}" onclick="verParte('${p.firestoreId}')">
            <div class="parte-header">
                <div class="parte-sector">${p.sector}</div>
                <div style="display:flex;align-items:center;gap:6px">
                    <div class="parte-estado ${p.estado}">${labels[p.estado] || p.estado}</div>
                    ${puedeEditar ? `<button type="button" class="btn-editar-informe" onclick="event.stopPropagation(); editarParte('${p.firestoreId}')">EDITAR</button>` : ''}
                </div>
            </div>
            <div style="font-size:10px;color:var(--muted);margin:4px 0;font-family:var(--font-mono)">
                ${fechaHoraCarga(p)} · TURNO ${(p.turno||'').toUpperCase()}
            </div>
            <div style="font-size:13px;">${p.realizada}</div>
        </div>`;
    }).join('');
}

// ══ RENDER NOVEDADES ══
function renderHistorialSup()  { renderListaNovedades('sup-nov',  'historial-sup-list'); }
function renderNovedadesMtto() { renderListaNovedades('mtto-nov', 'mtto-novedades-list'); }
function renderNovedadesVis()  { renderListaNovedades('vis-nov',  'novedades-vis-list'); }

// ── Filtros de búsqueda de novedades (mismos filtros en Producción, Mantenimiento y Visualizador) ──
const NOV_FILTROS = [
    { pre: 'sup-nov',  list: 'historial-sup-list' },
    { pre: 'mtto-nov', list: 'mtto-novedades-list' },
    { pre: 'vis-nov',  list: 'novedades-vis-list' }
];
const normTxt = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function initFiltrosNovedades() {
    NOV_FILTROS.forEach(({ pre, list }) => {
        const l = document.getElementById(list);
        if (!l || document.getElementById(`${pre}-buscar`)) return;
        const wrap = document.createElement('div');
        wrap.innerHTML = `
            <div class="filtros-inline filtros-nov">
                <div class="fi-group fi-grow"><label>Buscar</label>
                    <input type="search" id="${pre}-buscar" placeholder="Descripción, responsable, usuario, comentario..." autocomplete="off"></div>
                <div class="fi-group"><label>Sector</label>
                    <select id="${pre}-sector"><option value="">Todos</option></select></div>
                <div class="fi-group"><label>Tipo</label>
                    <select id="${pre}-tipo">
                        <option value="">Todos</option>
                        <option value="urgente">Urgente</option>
                        <option value="problema">Problema</option>
                        <option value="observacion">Observación</option>
                    </select></div>
                <div class="fi-group"><label>Estado</label>
                    <select id="${pre}-estado">
                        <option value="">Todos</option>
                        <option value="si">Resuelto</option>
                        <option value="en-curso">Se inició</option>
                        <option value="no">Pendiente</option>
                    </select></div>
                <div class="fi-group"><label>Turno</label>
                    <select id="${pre}-turno"><option value="">Todos</option></select></div>
                <div class="fi-group"><label>Desde</label><input type="date" id="${pre}-desde"></div>
                <div class="fi-group"><label>Hasta</label><input type="date" id="${pre}-hasta"></div>
                <button type="button" class="btn btn-sm btn-outline" id="${pre}-limpiar" title="Limpiar filtros">✕</button>
            </div>
            <div class="nov-filtro-count" id="${pre}-count"></div>`;
        l.parentNode.insertBefore(wrap, l);
        const rerender = () => renderListaNovedades(pre, list);
        ['buscar'].forEach(id => document.getElementById(`${pre}-${id}`).addEventListener('input', rerender));
        ['sector', 'tipo', 'estado', 'turno', 'desde', 'hasta'].forEach(id =>
            document.getElementById(`${pre}-${id}`).addEventListener('change', rerender));
        document.getElementById(`${pre}-limpiar`).addEventListener('click', () => {
            ['buscar', 'sector', 'tipo', 'estado', 'turno', 'desde', 'hasta'].forEach(id => { document.getElementById(`${pre}-${id}`).value = ''; });
            rerender();
        });
    });
}

// Completa las opciones de Sector / Turno con lo que hay realmente cargado (conserva la selección)
function actualizarOpcionesFiltroNov(pre) {
    const completar = (id, valores, etiqueta = v => v) => {
        const sel = document.getElementById(`${pre}-${id}`);
        if (!sel) return;
        const firma = valores.join('|');
        if (sel.dataset.firma === firma) return;
        const actual = sel.value;
        sel.innerHTML = '<option value="">Todos</option>' + valores.map(v => `<option value="${escaparHTML(v)}">${escaparHTML(etiqueta(v))}</option>`).join('');
        sel.value = valores.includes(actual) ? actual : '';
        sel.dataset.firma = firma;
    };
    completar('sector', [...new Set(state.novedades.map(n => n.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')));
    completar('turno',  [...new Set(state.novedades.map(n => n.turno).filter(Boolean))].sort(), v => v.charAt(0).toUpperCase() + v.slice(1));
}

function filtrarNovedades(pre) {
    const v = id => document.getElementById(`${pre}-${id}`)?.value || '';
    const q = normTxt(v('buscar').trim());
    const sector = v('sector'), tipo = v('tipo'), estado = v('estado'), turno = v('turno');
    const desde = v('desde') ? new Date(`${v('desde')}T00:00:00`).getTime() : 0;
    const hasta = v('hasta') ? new Date(`${v('hasta')}T23:59:59.999`).getTime() : Infinity;
    const tipoLabel = { problema: 'problema', observacion: 'observacion', urgente: 'urgente' };
    return state.novedades.filter(n => {
        if (sector && n.sector !== sector) return false;
        if (tipo && n.tipo !== tipo) return false;
        if (turno && n.turno !== turno) return false;
        if (estado) {
            const e = n.resuelto === 'si' ? 'si' : n.resuelto === 'en-curso' ? 'en-curso' : 'no';
            if (e !== estado) return false;
        }
        const ts = n.timestamp || 0;
        if (ts < desde || ts > hasta) return false;
        if (q) {
            const pajar = normTxt([
                n.sector, n.descripcion, n.usuario, n.responsable, n.turno, n.fechaCorta, tipoLabel[n.tipo] || n.tipo,
                n.usuarioActualizacion, ...(n.comentarios || []).flatMap(c => [c.usuario, c.texto])
            ].join(' '));
            if (!q.split(/\s+/).every(p => pajar.includes(p))) return false;
        }
        return true;
    });
}

function renderListaNovedades(pre, listId) {
    const list = document.getElementById(listId);
    if (!list) return;
    actualizarOpcionesFiltroNov(pre);
    const total = state.novedades.length;
    const lista = filtrarNovedades(pre);
    const cnt = document.getElementById(`${pre}-count`);
    if (cnt) cnt.textContent = total ? (lista.length === total ? `${total} novedades` : `${lista.length} de ${total} novedades`) : '';
    list.innerHTML = lista.length ? buildNovedadesHtml(lista)
        : emptyMsg(total ? 'Ninguna novedad coincide con los filtros.' : 'Sin novedades.');
}
initFiltrosNovedades();

function buildNovedadesHtml(arr) {
    if (!arr.length) return emptyMsg('Sin novedades.');
    const tipoLabel     = { problema:'⚠ PROBLEMA', observacion:'OBSERVACIÓN', urgente:'🔴 URGENTE' };
    // Labels cortos y directos
    const resueltoLabel = { si: 'RESUELTO', no: 'PENDIENTE', 'en-curso': 'SE INICIÓ' };
    return arr.map(n => `
        <div class="novedad-card tipo-${n.tipo}" onclick="verNovedad('${n.firestoreId}')">
            <div class="novedad-header">
                <div class="novedad-sector">${n.sector}</div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
                    <span class="novedad-tipo-badge ${n.tipo}">${tipoLabel[n.tipo] || n.tipo}</span>
                    <span class="novedad-resuelto ${n.resuelto}">${resueltoLabel[n.resuelto] || n.resuelto}</span>
                    ${state.role === 'supervisor' && n.usuario === state.currentUser
                        ? `<button type="button" class="btn-editar-nov" onclick="event.stopPropagation(); editarNovedad('${n.firestoreId}')">✎ EDITAR</button>` : ''}
                </div>
            </div>
            <div style="font-size:10px;color:var(--muted);margin:4px 0;font-family:var(--font-mono)">
                ${fechaHoraCarga(n)} · TURNO ${(n.turno||'').toUpperCase()} · ${n.usuario}
            </div>
            <div style="font-size:13px;">${n.descripcion}</div>
            ${n.responsable ? `<div style="font-size:10px;color:var(--muted);margin-top:8px;font-family:var(--font-mono)">RESPONSABLE: ${n.responsable}</div>` : ''}
            ${respuestaMttoHtml(n)}
        </div>`).join('');
}

// Resumen de la respuesta de mantenimiento (último comentario / cambio de estado) dentro de la tarjeta
function respuestaMttoHtml(n) {
    const coms = n.comentarios || [];
    if (!coms.length && !n.usuarioActualizacion) return '';
    const esc = t => String(t ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const ult = coms[coms.length - 1];
    return `
        <div class="nov-resp">
            <div class="nov-resp-label">RESPUESTA DE MANTENIMIENTO${coms.length > 1 ? ` · 💬 ${coms.length}` : ''}</div>
            ${ult ? `<div class="nov-resp-texto"><b>${esc(ult.usuario)}:</b> ${esc(ult.texto)}</div>` : ''}
            ${n.usuarioActualizacion ? `<div class="nov-resp-meta">Estado actualizado por ${esc(n.usuarioActualizacion)}${n.fechaActualizacion ? ' · ' + new Date(n.fechaActualizacion).toLocaleString('es-AR') : ''}</div>` : ''}
        </div>`;
}

// ══ RENDER INFORMES ══
function renderInformes() {
    // Mantenimiento: ve sus informes según el alcance elegido (grupo / individual / todos)
    const listMtto = document.getElementById('mtto-informes-list');
    if (listMtto) {
        const permitidos = usuariosSegunAlcance();
        let visibles = permitidos
            ? state.informes.filter(inf => permitidos.includes(inf.usuarioCreador))
            : state.informes;
        const persona = valorPersona('historial-persona');
        if (persona) visibles = visibles.filter(inf => coincidePersona(inf.usuarioCreador, persona));
        listMtto.innerHTML = buildInformesHtml(visibles, 'mtto');
    }

    // Pestaña extra de Javier: todos los informes, sin filtrar
    const listMttoTodos = document.getElementById('mtto-todos-informes-list');
    if (listMttoTodos) {
        const persona = valorPersona('mtto-todos-persona');
        listMttoTodos.innerHTML = buildInformesHtml(persona
            ? state.informes.filter(inf => coincidePersona(inf.usuarioCreador, persona))
            : state.informes, 'mtto');
    }

    // Supervisor (Producción): ve todos los informes, salvo los de mantenimiento (no le corresponden)
    const listSup = document.getElementById('sup-informes-list');
    if (listSup) {
        const visiblesSup = state.informes.filter(inf => !ALL_MTTO_NOMBRES.includes(inf.usuarioCreador));
        listSup.innerHTML = buildInformesHtml(visiblesSup, 'sup');
    }

    // Visualizador/admin: ve todos, con filtros propios
    renderInformesVis();
}

function buildInformesHtml(arr, prefix) {
    if (!arr.length) return emptyMsg('Sin informes.');
    return arr.map(inf => {
        const fc = inf.fechaCreacion ? new Date(inf.fechaCreacion).toLocaleString('es-AR') : '—';
        const fe = inf.fechaEdicion  ? new Date(inf.fechaEdicion).toLocaleString('es-AR')  : null;
        const esPropio = inf.usuarioCreador === state.currentUser;
        return `
        <div class="informe-card" onclick="verInforme('${inf.firestoreId}')">
            <div class="informe-header">
                <div class="informe-asunto">${inf.asunto}</div>
                ${esPropio ? `
                <div class="informe-acciones">
                    <button type="button" class="btn-editar-informe" onclick="event.stopPropagation(); editarInforme_${prefix}('${inf.firestoreId}')">EDITAR</button>
                    <button type="button" class="btn-borrar-informe" onclick="event.stopPropagation(); borrarInforme('${inf.firestoreId}')">BORRAR</button>
                </div>` : ''}
            </div>
            <div class="informe-meta">
                De: ${inf.usuarioCreador || '—'} · Creado: ${fc}${fe ? ` · Editado: ${fe}` : ''}
            </div>
        </div>`;
    }).join('');
}

// ══ INFORMES — VISUALIZADOR (solo lectura, filtrable) ══
function renderInformesVis() {
    const el = document.getElementById('informes-vis-list');
    if (!el) return;
    el.innerHTML = buildInformesHtmlSoloLectura(state.informesFiltrados);
}

function buildInformesHtmlSoloLectura(arr) {
    if (!arr.length) return emptyMsg('Sin informes.');
    return arr.map(inf => {
        const fc = inf.fechaCreacion ? new Date(inf.fechaCreacion).toLocaleString('es-AR') : '—';
        const fe = inf.fechaEdicion  ? new Date(inf.fechaEdicion).toLocaleString('es-AR')  : null;
        const equipo = equipoDe(inf.usuarioCreador);
        return `
        <div class="informe-card" onclick="verInforme('${inf.firestoreId}')">
            <div class="informe-header">
                <div class="informe-asunto">${inf.asunto}</div>
            </div>
            <div class="informe-meta">
                De: ${inf.usuarioCreador || '—'}${equipo ? ` (${equipo})` : ''} · Creado: ${fc}${fe ? ` · Editado: ${fe}` : ''}
            </div>
        </div>`;
    }).join('');
}

// ══ VER INFORME (detalle, formato carta) ══
window.verInforme = (id) => {
    const inf = state.informes.find(x => x.firestoreId === id);
    if (!inf) return;
    const fc = inf.fechaCreacion ? new Date(inf.fechaCreacion).toLocaleString('es-AR') : '—';
    const fe = inf.fechaEdicion  ? new Date(inf.fechaEdicion).toLocaleString('es-AR')  : null;
    const equipo = equipoDe(inf.usuarioCreador);

    let meta = `${fc} · Por ${inf.usuarioCreador || '—'}`;
    if (equipo) meta += ` (${equipo})`;
    if (fe) meta += ` · Editado ${fe} por ${inf.usuarioEdicion || '—'}`;

    document.getElementById('modal-informe-asunto').textContent = inf.asunto;
    document.getElementById('modal-informe-meta').textContent   = meta;
    document.getElementById('modal-informe-cuerpo').innerHTML   = (inf.cuerpo || '').replace(/\n/g, '<br>');
    document.getElementById('modal-informe-overlay').style.display = 'flex';
};
window.cerrarModalInforme = () => document.getElementById('modal-informe-overlay').style.display = 'none';

// ══ BORRAR INFORME (solo el propio autor) ══
window.borrarInforme = async (id) => {
    const inf = state.informes.find(x => x.firestoreId === id);
    if (!inf || inf.usuarioCreador !== state.currentUser) return;
    if (!confirm(`¿Borrar el informe "${inf.asunto}"? Esta acción no se puede deshacer.`)) return;
    try {
        await deleteDoc(doc(db, COL_INFORMES, id));
        showToast('✓ Informe borrado');
    } catch (e) {
        showToast('Error al borrar', true);
        console.error(e);
    }
};

document.getElementById('informes-btn-filtrar')?.addEventListener('click', aplicarFiltrosInformes);
document.getElementById('informes-btn-limpiar')?.addEventListener('click', () => {
    ['informes-filtro-desde','informes-filtro-hasta'].forEach(id => document.getElementById(id).value = '');
    const sel = document.getElementById('informes-filtro-usuario');
    if (sel) sel.value = '';
    const per = document.getElementById('informes-filtro-persona');
    if (per) per.value = '';
    state.informesFiltrados = [...state.informes];
    renderInformesVis();
});

function aplicarFiltrosInformes() {
    const desde   = document.getElementById('informes-filtro-desde').value;
    const hasta   = document.getElementById('informes-filtro-hasta').value;
    const usuario = document.getElementById('informes-filtro-usuario')?.value || '';
    const equipo  = TEAMS[usuario] || null;
    const persona = valorPersona('informes-filtro-persona');

    state.informesFiltrados = state.informes.filter(inf => {
        const fecha = new Date(inf.fechaCreacion || inf.timestamp);
        if (desde && fecha < new Date(desde)) return false;
        if (hasta && fecha > new Date(hasta + 'T23:59:59')) return false;
        if (equipo) {
            if (!equipo.includes(inf.usuarioCreador)) return false;
        } else if (usuario && inf.usuarioCreador !== usuario) {
            return false;
        }
        if (persona && !coincidePersona(inf.usuarioCreador, persona)) return false;
        return true;
    });
    renderInformesVis();
}
document.getElementById('informes-filtro-persona')?.addEventListener('input', aplicarFiltrosInformes);

// ══ MÓDULO INFORME (compartido entre mantenimiento y supervisor) ══
// Activa una pestaña buscando el botón de navegación por su atributo data-*
function activarTab(attr, tabId) {
    document.querySelector(`[${attr}="${tabId}"]`)?.click();
}

function crearModuloInformes(prefix, tabAttr, tabId) {
    const asuntoEl = document.getElementById(`${prefix}-informe-asunto`);
    const cuerpoEl = document.getElementById(`${prefix}-informe-cuerpo`);
    const btnEl    = document.getElementById(`${prefix}-btn-informe`);
    const cancelEl = document.getElementById(`${prefix}-btn-informe-cancelar`);
    if (!asuntoEl || !cuerpoEl || !btnEl) return;

    let editId = null;

    function resetForm() {
        asuntoEl.value = '';
        cuerpoEl.value = '';
        editId = null;
        btnEl.textContent = 'REGISTRAR INFORME';
        if (cancelEl) cancelEl.style.display = 'none';
    }

    btnEl.addEventListener('click', async () => {
        const asunto = asuntoEl.value.trim();
        const cuerpo = cuerpoEl.value.trim();
        if (!asunto || !cuerpo) { showToast('Faltan datos obligatorios', true); return; }

        btnEl.disabled = true;
        btnEl.textContent = 'GUARDANDO...';

        try {
            if (editId) {
                await updateDoc(doc(db, COL_INFORMES, editId), {
                    asunto,
                    cuerpo,
                    fechaEdicion:   Date.now(),
                    usuarioEdicion: state.currentUser
                });
                showToast('✓ Informe actualizado correctamente');
            } else {
                await addDoc(collection(db, COL_INFORMES), {
                    timestamp:      Date.now(),
                    asunto,
                    cuerpo,
                    usuarioCreador: state.currentUser,
                    fechaCreacion:  Date.now(),
                    fechaEdicion:   null,
                    usuarioEdicion: null
                });
                showToast('✓ Informe registrado correctamente');
            }
            resetForm();
        } catch (e) {
            showToast('Error al guardar', true);
            console.error(e);
        } finally {
            btnEl.disabled = false;
            if (!editId) btnEl.textContent = 'REGISTRAR INFORME';
        }
    });

    if (cancelEl) {
        cancelEl.style.display = 'none';
        cancelEl.addEventListener('click', resetForm);
    }

    window[`editarInforme_${prefix}`] = (id) => {
        const inf = state.informes.find(x => x.firestoreId === id);
        if (!inf) return;
        editId = id;
        asuntoEl.value = inf.asunto || '';
        cuerpoEl.value = inf.cuerpo || '';
        btnEl.textContent = 'GUARDAR CAMBIOS';
        if (cancelEl) cancelEl.style.display = 'block';
        activarTab(tabAttr, tabId);               // salta a la pestaña donde vive el formulario
        asuntoEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
}

crearModuloInformes('mtto', 'data-ctab', 'tab-informe');
crearModuloInformes('sup',  'data-stab', 'tab-sup-informe');

// ══ SIDEBAR ══
function renderSidebar() {
    renderSidebarNovedades();
    renderSidebarResumen();
}


function renderSidebarNovedades() {
    const el = document.getElementById('sidebar-novedades-recientes');
    if (!el) return;
    const recientes = state.novedades.slice(0, 4);
    if (!recientes.length) { el.innerHTML = emptyMsg('Sin novedades.'); return; }
    const tipoClass = { urgente:'u', problema:'p', observacion:'o' };
    const tipoLabel = { urgente:'URGENTE', problema:'PROBLEMA', observacion:'OBS.' };
    el.innerHTML = recientes.map(n => `
        <div class="sb-nov ${tipoClass[n.tipo]||''}" onclick="verNovedad('${n.firestoreId}')">
            <div class="sb-nov-head">
                <span class="sb-nov-sector">${n.sector}</span>
                <span class="sb-nov-badge ${tipoClass[n.tipo]||''}">${tipoLabel[n.tipo]||n.tipo}</span>
            </div>
            <div class="sb-nov-meta">${n.fechaCorta} · ${(n.turno||'').toUpperCase()}</div>
        </div>`).join('');
}

function renderSidebarResumen() {
    const el = document.getElementById('sidebar-resumen');
    if (!el) return;
    const hoy = new Date();
    const inicioSemana = new Date(hoy);
    inicioSemana.setDate(hoy.getDate() - hoy.getDay());
    inicioSemana.setHours(0, 0, 0, 0);
    const partesSemanales = state.partes.filter(p => p.timestamp >= inicioSemana.getTime());
    const novSemanales    = state.novedades.filter(n => n.timestamp >= inicioSemana.getTime());
    const urgentes        = novSemanales.filter(n => n.tipo === 'urgente' && n.resuelto !== 'si');
    const resueltas       = novSemanales.filter(n => n.resuelto === 'si').length;
    const tasaResolucion  = novSemanales.length ? Math.round((resueltas/novSemanales.length)*100) : 0;
    el.innerHTML = `
        <div class="sb-stat-row"><span class="sb-stat-name">Partes esta semana</span><span class="sb-stat-val">${partesSemanales.length}</span></div>
        <div class="sb-stat-row"><span class="sb-stat-name">Novedades</span><span class="sb-stat-val">${novSemanales.length}</span></div>
        <div class="sb-stat-row"><span class="sb-stat-name">Urgentes sin resolver</span><span class="sb-stat-val" style="color:#ff6b57">${urgentes.length}</span></div>
        <div class="sb-stat-row"><span class="sb-stat-name">Tasa de resolución</span><span class="sb-stat-val" style="color:#63b167">${tasaResolucion}%</span></div>`;
}

function emptyMsg(txt) {
    return `<p style="color:var(--muted);font-family:var(--font-mono);font-size:12px;padding:16px 0">${txt}</p>`;
}

// ══ TURNO / ESTADO (MTTO) ══
document.querySelectorAll('.turno-btn:not(.turno-sup)').forEach(b => b.addEventListener('click', e => {
    document.querySelectorAll('.turno-btn:not(.turno-sup)').forEach(x => x.classList.remove('selected'));
    e.target.classList.add('selected');
    state.turnoActivo = e.target.dataset.turno;
}));

document.querySelectorAll('.estado-btn').forEach(b => b.addEventListener('click', e => {
    document.querySelectorAll('.estado-btn').forEach(x => x.classList.remove('selected'));
    e.target.classList.add('selected');
    state.estadoActivo = e.target.dataset.estado;
}));

// ══ TURNO / TIPO (SUPERVISOR) ══
document.querySelectorAll('.turno-btn.turno-sup').forEach(b => b.addEventListener('click', e => {
    document.querySelectorAll('.turno-btn.turno-sup').forEach(x => x.classList.remove('selected'));
    e.target.classList.add('selected');
    state.supTurno = e.target.dataset.turno;
}));

document.querySelectorAll('.tipo-btn').forEach(b => b.addEventListener('click', e => {
    document.querySelectorAll('.tipo-btn').forEach(x => x.classList.remove('selected'));
    e.target.classList.add('selected');
    state.supTipo = e.target.dataset.tipo;
}));

// ══ SECTOR "OTROS" ══
document.getElementById('campo-sector')?.addEventListener('change', function () {
    const wrap = document.getElementById('campo-sector-otro-wrap');
    wrap.style.display = this.value === 'Otros' ? 'block' : 'none';
    if (this.value !== 'Otros') document.getElementById('campo-sector-otro').value = '';
});

// ══ ORDEN DE TRABAJO — MANTENIMIENTO TERCIARIZADO ══
configurarCampoOtro('ot-proveedor', 'ot-proveedor-otro');
configurarCampoOtro('ot-tecnico', 'ot-tecnico-otro');

function hoyISO() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
}

// Cada OT se arma por días: se elige la fecha, se cargan ítems, y se puede
// agregar otro día (con su propia fecha) y seguir cargando ítems.
function otAgregarDia(fecha) {
    const cont = document.getElementById('ot-dias');
    if (!cont) return null;
    const dia = document.createElement('div');
    dia.className = 'ot-dia';
    dia.innerHTML = `
        <div class="ot-dia-head">
            <div class="field ot-dia-field">
                <label class="ot-dia-num">Día de trabajo</label>
                <input type="date" class="ot-dia-fecha" value="${fecha || hoyISO()}">
            </div>
            <button type="button" class="ot-item-del ot-dia-del" title="Quitar día">✕</button>
        </div>
        <div class="ot-dia-items"></div>
        <button type="button" class="btn-ot-add ot-dia-add">
            <span class="ot-add-icon">+</span>
            <span>NUEVO ÍTEM</span>
        </button>`;
    dia.querySelector('.ot-dia-del').addEventListener('click', () => {
        dia.remove();
        otRenumerarDias();
    });
    dia.querySelector('.ot-dia-add').addEventListener('click', () => otAgregarItem(dia));
    cont.appendChild(dia);
    otAgregarItem(dia);
    otRenumerarDias();
    return dia;
}

function otAgregarItem(dia) {
    const cont = dia.querySelector('.ot-dia-items');
    if (!cont) return;
    const item = document.createElement('div');
    item.className = 'ot-item';
    item.innerHTML = `
        <div class="ot-item-head">
            <span class="ot-item-num"></span>
            <button type="button" class="ot-item-del" title="Quitar ítem">✕</button>
        </div>
        <div class="ot-item-grid">
            <div class="field">
                <label>OT</label>
                <input type="text" class="ot-numero" inputmode="numeric" placeholder="N° de OT">
            </div>
            <div class="field ot-desc">
                <label>Descripción</label>
                <input type="text" class="ot-descripcion" placeholder="Trabajo realizado...">
            </div>
            <div class="field">
                <label>Hora inicio</label>
                <input type="time" class="ot-hora-inicio">
            </div>
            <div class="field">
                <label>Hora fin</label>
                <input type="time" class="ot-hora-fin">
            </div>
        </div>`;
    item.querySelector('.ot-item-del').addEventListener('click', () => {
        item.remove();
        otRenumerarItems(dia);
    });
    cont.appendChild(item);
    otRenumerarItems(dia);
}

function otRenumerarItems(dia) {
    const items = dia.querySelectorAll('.ot-item');
    items.forEach((it, i) => {
        it.querySelector('.ot-item-num').textContent = 'ÍTEM ' + (i + 1);
        // con un solo ítem en el día no tiene sentido poder borrarlo
        it.querySelector('.ot-item-del').style.display = items.length > 1 ? '' : 'none';
    });
}

function otRenumerarDias() {
    const dias = document.querySelectorAll('#ot-dias .ot-dia');
    dias.forEach((d, i) => {
        d.querySelector('.ot-dia-num').textContent = 'Día de trabajo · DÍA ' + (i + 1);
        d.querySelector('.ot-dia-del').style.display = dias.length > 1 ? '' : 'none';
    });
}

function otReset() {
    document.getElementById('ot-titulo').value = '';
    document.getElementById('ot-proveedor').value = '';
    document.getElementById('ot-proveedor-otro').value = '';
    document.getElementById('ot-proveedor-otro').style.display = 'none';
    document.getElementById('ot-tecnico').value = '';
    document.getElementById('ot-tecnico-otro').value = '';
    document.getElementById('ot-tecnico-otro').style.display = 'none';
    document.getElementById('ot-dias').innerHTML = '';
    otAgregarDia();
}

if (document.getElementById('ot-dias')) {
    otReset();
    document.getElementById('ot-btn-dia').addEventListener('click', () => {
        // el nuevo día arranca con la fecha del último cargado
        const fechas = document.querySelectorAll('#ot-dias .ot-dia-fecha');
        const ultima = fechas.length ? fechas[fechas.length - 1].value : '';
        const nuevo = otAgregarDia(ultima || hoyISO());
        nuevo?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
}

document.getElementById('btn-guardar-orden')?.addEventListener('click', async () => {
    const titulo = document.getElementById('ot-titulo').value.trim();
    const proveedor = obtenerValorConOtro('ot-proveedor', 'ot-proveedor-otro');
    const trabajador = obtenerValorConOtro('ot-tecnico', 'ot-tecnico-otro');

    const items = [...document.querySelectorAll('#ot-dias .ot-item')].map(it => ({
        ot: it.querySelector('.ot-numero').value.trim(),
        fecha: it.closest('.ot-dia').querySelector('.ot-dia-fecha').value,
        descripcion: it.querySelector('.ot-descripcion').value.trim(),
        horaInicio: it.querySelector('.ot-hora-inicio').value,
        horaFin: it.querySelector('.ot-hora-fin').value
    }));

    const incompleto = items.some(i => !i.ot || !i.fecha || !i.descripcion || !i.horaInicio || !i.horaFin);
    if (!titulo || !proveedor || !trabajador || !items.length || incompleto) {
        showToast('Faltan datos obligatorios', true); return;
    }

    const btn = document.getElementById('btn-guardar-orden');
    btn.disabled = true;
    btn.textContent = 'GUARDANDO...';
    try {
        // La fecha ahora se carga por OT; a nivel documento queda la más antigua
        // para mantener el orden y la compatibilidad con registros anteriores.
        const fecha = items.map(i => i.fecha).sort()[0];
        const [y, m, d] = fecha.split('-');
        await addDoc(collection(db, COL_ORDENES), {
            timestamp: Date.now(),
            fechaTrabajo: fecha,                 // AAAA-MM-DD (ordenable)
            fechaCorta: `${d}/${m}/${y}`,
            titulo,
            proveedor,
            trabajadorTerciarizado: trabajador,
            items,
            usuarioCreador: state.currentUser
        });
        showToast('✓ Orden de trabajo registrada correctamente');
        otReset();
    } catch (e) {
        showToast('Error al guardar la orden', true);
        console.error(e);
    } finally {
        btn.disabled = false;
        btn.textContent = 'REGISTRAR ORDEN DE TRABAJO';
    }
});

// ══ REGISTRO OT — LISTADO DE ÓRDENES GUARDADAS ══
let registroOT = [];
let registroOTUnsub = null;

function escaparHTML(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, c => ({
        '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;'
    }[c]));
}

function suscribirRegistroOT() {
    if (registroOTUnsub) return;
    const q = query(collection(db, COL_ORDENES));
    registroOTUnsub = onSnapshot(q, snap => {
        registroOT = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
        registroOT.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        renderRegistroOT('');
        renderRegistroOT('admin-');
    }, err => {
        console.error('Error cargando Registro OT:', err);
        ['registro-ot-list','admin-registro-ot-list'].forEach(id => {
            const lista = document.getElementById(id);
            if (lista) lista.innerHTML = '<div class="empty-state">No se pudieron cargar las órdenes de trabajo.</div>';
        });
    });
}

function cargarRegistroOT() {
    // La suscripción se inicia al entrar al módulo OT de mantenimiento.
    suscribirRegistroOT();
}

function otFechaCorta(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
}

// Coincide por la fecha de algún ítem; los registros viejos (sin fecha por ítem) usan la del documento
function otTieneFecha(o, fecha) {
    const items = Array.isArray(o.items) ? o.items : [];
    if (items.some(i => i.fecha)) return items.some(i => i.fecha === fecha);
    return o.fechaTrabajo === fecha;
}

function renderRegistroOT(prefix = '') {
    const base = prefix ? 'admin-registro-ot-' : 'registro-ot-';
    const lista = document.getElementById(base + 'list');
    const total = document.getElementById(base + 'total');
    if (!lista) return;

    const buscar = (document.getElementById(base + 'buscar')?.value || '').trim().toLowerCase();
    const fecha = document.getElementById(base + 'fecha')?.value || '';

    const filtradas = registroOT.filter(o => {
        if (fecha && !otTieneFecha(o, fecha)) return false;
        if (!buscar) return true;
        const texto = [
            o.titulo, o.proveedor, o.trabajadorTerciarizado, o.usuarioCreador,
            ...(o.items || []).flatMap(i => [i.ot, i.titulo, i.descripcion, i.horaInicio, i.horaFin])
        ].join(' ').toLowerCase();
        return texto.includes(buscar);
    });

    if (total) total.textContent = `${filtradas.length} OT`;
    if (!filtradas.length) {
        lista.innerHTML = '<div class="empty-state">No hay órdenes de trabajo para mostrar.</div>';
        return;
    }

    lista.innerHTML = filtradas.map(o => {
        const items = Array.isArray(o.items) ? o.items : [];
        const tareas = items.map(i => `
            <div class="registro-ot-item">
                <div><span class="registro-ot-label">OT</span> ${escaparHTML(i.ot || '—')}</div>
                <div>
                    ${i.titulo ? `<div class="registro-ot-titulo">${escaparHTML(i.titulo)}</div>` : ''}
                    <div class="registro-ot-desc">${escaparHTML(i.descripcion || 'Sin descripción')}</div>
                </div>
                <div class="registro-ot-horas">${i.fecha ? escaparHTML(otFechaCorta(i.fecha)) + '<br>' : ''}${escaparHTML(i.horaInicio || '—')} → ${escaparHTML(i.horaFin || '—')}</div>
            </div>`).join('');

        return `
        <div class="registro-ot-card">
            <div class="registro-ot-head">
                <div>
                    ${o.titulo ? `<div class="registro-ot-titulo registro-ot-titulo-head">${escaparHTML(o.titulo)}</div>` : ''}
                    <div class="registro-ot-date">${escaparHTML(o.fechaCorta || o.fechaTrabajo || 'Sin fecha')}</div>
                    <div class="registro-ot-worker">${escaparHTML(o.trabajadorTerciarizado || 'Sin trabajador')}</div>
                </div>
                <div class="registro-ot-provider">${escaparHTML(o.proveedor || '')}</div>
            </div>
            <div class="registro-ot-items">${tareas || '<div class="registro-ot-desc">Sin ítems cargados.</div>'}</div>
            <div class="registro-ot-foot">Cargado por: ${escaparHTML(o.usuarioCreador || '—')}</div>
        </div>`;
    }).join('');
}

document.getElementById('registro-ot-buscar')?.addEventListener('input', () => renderRegistroOT(''));
document.getElementById('registro-ot-fecha')?.addEventListener('change', () => renderRegistroOT(''));
document.getElementById('admin-registro-ot-buscar')?.addEventListener('input', () => renderRegistroOT('admin-'));
document.getElementById('admin-registro-ot-fecha')?.addEventListener('change', () => renderRegistroOT('admin-'));

document.addEventListener('parted:subviewchange', (event) => {
    if (event.detail?.targetId === 'tab-ot-registro') cargarRegistroOT();
});

// ══ NAVEGACIÓN MTTO ══
document.querySelectorAll('[data-ctab]').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('[data-ctab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tabId = btn.dataset.ctab;
        document.querySelectorAll('#screen-carga .vis-panel').forEach(p => {
            p.style.display = 'none'; p.classList.remove('active');
        });
        const target = document.getElementById(tabId);
        if (target) { target.style.display = 'block'; target.classList.add('active'); }
    });
});

// ══ SUB-NAV "PARTES MTTO" (Javier): alternar Partes / Informes ══
document.querySelectorAll('#tab-mtto-todos [data-mtsub]').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('#tab-mtto-todos [data-mtsub]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        document.querySelectorAll('#tab-mtto-todos [id$="-panel"]').forEach(p => p.style.display = 'none');
        const target = document.getElementById(btn.dataset.mtsub);
        if (target) target.style.display = 'block';
    });
});

// ══ NAVEGACIÓN SUPERVISOR ══
document.querySelectorAll('[data-stab]').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('[data-stab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tabId = btn.dataset.stab;
        document.querySelectorAll('#screen-supervisor .vis-panel').forEach(p => {
            p.style.display = 'none'; p.classList.remove('active');
        });
        const target = document.getElementById(tabId);
        if (target) { target.style.display = 'block'; target.classList.add('active'); }
    });
});


// ══ PARO DE PRODUCCIÓN: minutos ══
function paroMinLabel(m) {
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    return `${m} min (${h} h${r ? ' ' + r + ' min' : ''})`;
}
function initParoMin() {
    document.querySelectorAll('.paro-min').forEach(wrap => {
        const sel = wrap.querySelector('input');
        sel.addEventListener('input', () => { sel.value = sel.value.replace(/\D/g, '').replace(/^0+(?=\d)/, ''); });
        const name = wrap.dataset.paroFor;
        const refresh = () => {
            const si = document.querySelector(`input[name="${name}"]:checked`)?.value === 'si';
            wrap.style.display = si ? 'block' : 'none';
            if (!si) sel.value = '';
        };
        document.querySelectorAll(`input[name="${name}"]`).forEach(r => r.addEventListener('change', refresh));
        wrap._refresh = refresh;
    });
}
// Lee el paro: devuelve { paroProduccion, paroMinutos } o null si falta indicar los minutos
function leerParo(radioName, selectId) {
    const paroProduccion = document.querySelector(`input[name="${radioName}"]:checked`)?.value || 'no';
    if (paroProduccion !== 'si') return { paroProduccion: 'no', paroMinutos: 0 };
    const min = parseInt(document.getElementById(selectId).value, 10);
    if (!min || min < 1) { showToast('Indicá cuántos minutos se paró la producción (solo el número)', true); return null; }
    if (min > 1440) { showToast('Los minutos de paro no pueden superar 1440 (24 h)', true); return null; }
    return { paroProduccion, paroMinutos: min };
}
function cargarParo(radioName, selectId, paro, minutos) {
    const val = paro === 'si' ? 'si' : 'no';
    const r = document.querySelector(`input[name="${radioName}"][value="${val}"]`);
    if (r) r.checked = true;
    const sel = document.getElementById(selectId);
    document.querySelector(`.paro-min[data-paro-for="${radioName}"]`)?._refresh();
    sel.value = val === 'si' && minutos ? String(minutos) : '';
}
function textoParo(o) {
    if (o.paroProduccion !== 'si') return 'No';
    return o.paroMinutos ? `Sí — ${paroMinLabel(o.paroMinutos)}` : 'Sí';
}

// ══ GUARDAR PARTE ══
document.getElementById('btn-guardar-parte')?.addEventListener('click', async () => {
    const sectorSelect = document.getElementById('campo-sector').value;
    const sectorOtro   = document.getElementById('campo-sector-otro').value.trim();
    const realizada    = document.getElementById('campo-realizada').value.trim();
    const solicitante  = document.getElementById('campo-solicitante').value.trim();
    const paro = leerParo('paroProduccion', 'campo-paro-min');
    if (!paro) return;
    const { paroProduccion, paroMinutos } = paro;

    let sector = sectorSelect;
    if (sectorSelect === 'Otros') {
        if (!sectorOtro) { showToast('Especificá el sector', true); return; }
        sector = sectorOtro;
    }
    if (!sector || !realizada || !state.turnoActivo || !state.estadoActivo) {
        showToast('Faltan datos obligatorios', true); return;
    }

    const btn = document.getElementById('btn-guardar-parte');
    btn.disabled = true;
    btn.textContent = 'GUARDANDO...';

    try {
        if (editPartId) {
            const original = state.partes.find(x => x.firestoreId === editPartId);
            if (!puedeEditarParte(original)) {
                showToast('No podés editar este parte', true);
            } else {
                await updateDoc(doc(db, COL_PARTES, editPartId), {
                    turno: state.turnoActivo,
                    sector,
                    realizada,
                    solicitante,
                    paroProduccion,
                    paroMinutos,
                    estado: state.estadoActivo
                });
                showToast('✓ Parte actualizado correctamente');
            }
        } else {
            await addDoc(collection(db, COL_PARTES), {
                timestamp:   Date.now(),
                fechaCorta:  new Date().toLocaleDateString('es-AR'),
                turno:       state.turnoActivo,
                sector,
                realizada,
                solicitante,
                paroProduccion,
                paroMinutos,
                estado:      state.estadoActivo,
                usuario:     state.currentUser
            });
            showToast('✓ Parte registrado correctamente');
        }
        resetFormMtto();
    } catch (e) {
        showToast('Error al guardar', true);
        console.error(e);
    } finally {
        btn.disabled = false;
        if (!editPartId) btn.textContent = 'REGISTRAR PARTE';
    }
});

// ══ RESPONSABLE / MTTO TERCIARIZADO (PRODUCCIÓN) ══
function configurarCampoOtro(selectId, inputId) {
    const select = document.getElementById(selectId);
    const input = document.getElementById(inputId);
    if (!select || !input) return;
    const actualizar = () => {
        const esOtro = select.value === 'otro';
        input.style.display = esOtro ? 'block' : 'none';
        if (!esOtro) input.value = '';
    };
    select.addEventListener('change', actualizar);
    actualizar();
}

configurarCampoOtro('sup-responsable', 'sup-responsable-otro');

function obtenerValorConOtro(selectId, inputId) {
    const select = document.getElementById(selectId);
    const input = document.getElementById(inputId);
    if (!select) return '';
    return select.value === 'otro' ? (input?.value.trim() || '') : select.value;
}

function cargarValorConOtro(selectId, inputId, valor) {
    const select = document.getElementById(selectId);
    const input = document.getElementById(inputId);
    if (!select) return;
    const opciones = [...select.options].map(o => o.value);
    if (!valor) {
        select.value = '';
        if (input) { input.value = ''; input.style.display = 'none'; }
    } else if (opciones.includes(valor)) {
        select.value = valor;
        if (input) { input.value = ''; input.style.display = 'none'; }
    } else {
        select.value = 'otro';
        if (input) { input.value = valor; input.style.display = 'block'; }
    }
}

// ══ GUARDAR NOVEDAD ══
document.getElementById('btn-guardar-novedad')?.addEventListener('click', async () => {
    const sector      = document.getElementById('sup-sector').value;
    const descripcion = document.getElementById('sup-descripcion').value.trim();
    const resp        = obtenerValorConOtro('sup-responsable', 'sup-responsable-otro');
    const resuelto    = document.querySelector('input[name="resuelto"]:checked')?.value || 'no';
    const paro = leerParo('sup-paro-produccion', 'sup-paro-min');
    if (!paro) return;
    const { paroProduccion, paroMinutos } = paro;

    if (!sector || !descripcion || !state.supTurno || !state.supTipo) {
        showToast('Faltan datos obligatorios', true); return;
    }

    const btn = document.getElementById('btn-guardar-novedad');
    btn.disabled = true;
    btn.textContent = 'GUARDANDO...';

    try {
        if (editNovId) {
            const orig = state.novedades.find(x => x.firestoreId === editNovId);
            if (!orig || orig.usuario !== state.currentUser) {
                showToast('No podés editar esta novedad', true); return;
            }
            await updateDoc(doc(db, COL_NOVEDADES, editNovId), {
                turno:          state.supTurno,
                sector,
                tipo:           state.supTipo,
                descripcion,
                responsable:    resp,
                paroProduccion,
                paroMinutos,
                resuelto,
                fechaEdicion:   Date.now(),
                usuarioEdicion: state.currentUser
            });
            showToast('✓ Novedad actualizada correctamente');
        } else {
            await addDoc(collection(db, COL_NOVEDADES), {
                timestamp:   Date.now(),
                fechaCorta:  new Date().toLocaleDateString('es-AR'),
                turno:       state.supTurno,
                sector,
                tipo:        state.supTipo,
                descripcion,
                responsable: resp,
                paroProduccion,
                paroMinutos,
                resuelto,
                usuario:     state.currentUser
            });
            showToast('✓ Novedad registrada correctamente');
        }
        resetFormSup();
    } catch (e) {
        showToast('Error al guardar', true);
        console.error(e);
    } finally {
        btn.disabled = false;
        btn.textContent = editNovId ? 'GUARDAR CAMBIOS' : 'REGISTRAR NOVEDAD';
    }
});

// ══ EDITAR NOVEDAD (producción, solo las propias) ══
let editNovId = null;

function editarNovedad(id) {
    const n = state.novedades.find(x => x.firestoreId === id);
    if (!n || n.usuario !== state.currentUser) { showToast('No podés editar esta novedad', true); return; }
    editNovId = id;

    document.getElementById('sup-sector').value      = n.sector || '';
    document.getElementById('sup-descripcion').value = n.descripcion || '';
    cargarValorConOtro('sup-responsable', 'sup-responsable-otro', n.responsable || '');
    cargarParo('sup-paro-produccion', 'sup-paro-min', n.paroProduccion, n.paroMinutos);
    const rad = document.querySelector(`input[name="resuelto"][value="${n.resuelto || 'no'}"]`);
    if (rad) rad.checked = true;

    document.querySelectorAll('.turno-btn.turno-sup').forEach(b => b.classList.toggle('selected', b.dataset.turno === n.turno));
    document.querySelectorAll('.tipo-btn').forEach(b => b.classList.toggle('selected', b.dataset.tipo === n.tipo));
    state.supTurno = n.turno || null;
    state.supTipo  = n.tipo  || null;

    document.getElementById('btn-guardar-novedad').textContent = 'GUARDAR CAMBIOS';
    document.getElementById('btn-cancelar-novedad').style.display = 'block';
    document.getElementById('edit-nov-banner').style.display = 'block';
    activarTab('data-stab', 'tab-sup-nuevo');
    document.getElementById('sup-descripcion').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
window.editarNovedad = editarNovedad;

document.getElementById('btn-cancelar-novedad')?.addEventListener('click', () => resetFormSup());

// ══ FILTROS ══
document.getElementById('btn-filtrar')?.addEventListener('click', aplicarFiltros);
document.getElementById('filtro-persona')?.addEventListener('input', aplicarFiltros);
document.getElementById('btn-limpiar')?.addEventListener('click', () => {
    ['filtro-desde','filtro-hasta'].forEach(id => document.getElementById(id).value = '');
    ['filtro-sector','filtro-estado','filtro-equipo','filtro-persona'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    state.partesFiltrados = [...state.partes];
    renderPartes(); actualizarKpis(); renderSidebar(); renderCharts();
});

function aplicarFiltros() {
    const desde  = document.getElementById('filtro-desde').value;
    const hasta  = document.getElementById('filtro-hasta').value;
    const sector = document.getElementById('filtro-sector').value;
    const estado = document.getElementById('filtro-estado')?.value || '';
    const equipo  = TEAMS[document.getElementById('filtro-equipo')?.value] || null;
    const persona = valorPersona('filtro-persona');

    state.partesFiltrados = state.partes.filter(p => {
        const fecha = new Date(p.timestamp);
        if (desde && fecha < new Date(desde)) return false;
        if (hasta && fecha > new Date(hasta + 'T23:59:59')) return false;
        if (sector && p.sector !== sector) return false;
        if (equipo && !equipo.includes(p.usuario)) return false;
        if (persona && !coincidePersona(p.usuario, persona)) return false;
        if (estado) {
            const norm = (p.estado === 'en-progreso') ? 'en-proceso' : p.estado;
            if (norm !== estado) return false;
        }
        return true;
    });
    renderPartes(); actualizarKpis(); renderSidebar(); renderCharts();
}

// ══ NAVEGACIÓN VISUALIZADOR ══
document.querySelectorAll('.vis-nav-btn[data-vtab]').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.vis-nav-btn[data-vtab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tabId = btn.dataset.vtab;
        document.querySelectorAll('#screen-vis .vis-panel').forEach(p => {
            p.style.display = 'none'; p.classList.remove('active');
        });
        const target = document.getElementById(tabId);
        if (target) { target.style.display = 'block'; target.classList.add('active'); }
        if (tabId === 'tab-stats') { actualizarKpisStats(); renderCharts(); }
    });
});

window.switchToTab = (tabId) => {
    const btn = document.querySelector(`.vis-nav-btn[data-vtab="${tabId}"]`);
    if (btn) btn.click();
};

// ══ TOAST ══
function showToast(m, err = false) {
    const t = document.getElementById('toast');
    t.textContent = m;
    t.className = `toast ${err ? 'err' : ''} show`;
    setTimeout(() => t.classList.remove('show'), 3000);
}

// ══ RESET FORMS ══
function resetFormMtto() {
    document.getElementById('campo-realizada').value    = '';
    document.getElementById('campo-solicitante').value  = '';
    document.getElementById('campo-sector').value       = '';
    document.getElementById('campo-sector-otro').value  = '';
    document.getElementById('campo-sector-otro-wrap').style.display = 'none';
    document.querySelectorAll('.turno-btn:not(.turno-sup), .estado-btn')
        .forEach(b => b.classList.remove('selected'));
    cargarParo('paroProduccion', 'campo-paro-min', 'no', 0);
    state.turnoActivo = null; state.estadoActivo = null;

    editPartId = null;
    const btnGuardar = document.getElementById('btn-guardar-parte');
    const btnCancelar = document.getElementById('btn-cancelar-parte');
    if (btnGuardar) btnGuardar.textContent = 'REGISTRAR PARTE';
    if (btnCancelar) btnCancelar.style.display = 'none';
}

// ══ EDITAR PARTE (solo el propio autor, y solo si no está completada) ══
let editPartId = null;

window.editarParte = (id) => {
    const p = state.partes.find(x => x.firestoreId === id);
    if (!p) return;
    if (!puedeEditarParte(p)) {
        showToast('No podés editar este parte', true);
        return;
    }

    editPartId = id;

    document.getElementById('campo-solicitante').value = p.solicitante || '';
    document.getElementById('campo-realizada').value   = p.realizada || '';

    const sectoresConocidos = Array.from(document.getElementById('campo-sector').options).map(o => o.value);
    if (sectoresConocidos.includes(p.sector)) {
        document.getElementById('campo-sector').value = p.sector;
        document.getElementById('campo-sector-otro-wrap').style.display = 'none';
    } else {
        document.getElementById('campo-sector').value = 'Otros';
        document.getElementById('campo-sector-otro-wrap').style.display = 'block';
        document.getElementById('campo-sector-otro').value = p.sector || '';
    }

    cargarParo('paroProduccion', 'campo-paro-min', p.paroProduccion, p.paroMinutos);

    document.querySelectorAll('.turno-btn:not(.turno-sup)').forEach(b => {
        b.classList.toggle('selected', b.dataset.turno === p.turno);
    });
    state.turnoActivo = p.turno || null;

    const estadoNorm = p.estado === 'en-progreso' ? 'en-proceso' : p.estado;
    document.querySelectorAll('.estado-btn').forEach(b => {
        b.classList.toggle('selected', b.dataset.estado === estadoNorm);
    });
    state.estadoActivo = estadoNorm || null;

    const btnGuardar = document.getElementById('btn-guardar-parte');
    const btnCancelar = document.getElementById('btn-cancelar-parte');
    if (btnGuardar) btnGuardar.textContent = 'GUARDAR CAMBIOS';
    if (btnCancelar) btnCancelar.style.display = 'block';

    activarTab('data-ctab', 'tab-nuevo');
    document.getElementById('campo-realizada').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

document.getElementById('btn-cancelar-parte')?.addEventListener('click', resetFormMtto);

function resetFormSup() {
    document.getElementById('sup-descripcion').value = '';
    cargarValorConOtro('sup-responsable', 'sup-responsable-otro', '');
    cargarParo('sup-paro-produccion', 'sup-paro-min', 'no', 0);
    document.getElementById('sup-sector').value      = '';
    document.querySelectorAll('.turno-btn.turno-sup, .tipo-btn')
        .forEach(b => b.classList.remove('selected'));
    const no = document.querySelector('input[name="resuelto"][value="no"]');
    if (no) no.checked = true;
    state.supTurno = null; state.supTipo = null;
    editNovId = null;
    const bg = document.getElementById('btn-guardar-novedad');
    if (bg) bg.textContent = 'REGISTRAR NOVEDAD';
    const bc = document.getElementById('btn-cancelar-novedad');
    if (bc) bc.style.display = 'none';
    const bn = document.getElementById('edit-nov-banner');
    if (bn) bn.style.display = 'none';
}

window.doLogout = () => location.reload();

// ══ VER PARTE ══
window.verParte = (id) => {
    const p = state.partes.find(x => x.firestoreId === id);
    if (!p) return;
    const estadoLabels = {
        completado: 'COMPLETADO', pendiente: 'PENDIENTE',
        'en-proceso': 'EN PROCESO', 'en-progreso': 'EN PROCESO'
    };
    document.getElementById('modal-sector').textContent      = p.sector;
    document.getElementById('modal-meta').textContent        = `${fechaHoraCarga(p)} · Por ${p.usuario}`;
    document.getElementById('modal-realizada').textContent   = p.realizada;
    document.getElementById('modal-responsable').textContent = p.solicitante || '—';
    document.getElementById('modal-solicitada').textContent  = textoParo(p);
    document.getElementById('modal-turno').textContent       = (p.turno || '').toUpperCase();
    document.getElementById('modal-estado').textContent      = estadoLabels[p.estado] || (p.estado||'').toUpperCase();

    // Puede editar el propio autor, o los usuarios con permiso ampliado
    // (mtto, Javier, admin), siempre que la tarea no esté completada.
    const btnEditar = document.getElementById('modal-btn-editar-parte');
    const editWrap  = document.getElementById('modal-edit-wrap');
    if (editWrap) editWrap.style.display = 'none';
    const puedeEditar = puedeEditarParte(p);
    if (btnEditar) {
        btnEditar.style.display = puedeEditar ? 'block' : 'none';
        btnEditar.onclick = () => {
            if (state.role === 'mantenimiento') {
                // El usuario tiene su propia pantalla de carga: reutilizamos ese formulario.
                cerrarModal();
                editarParte(id);
            } else {
                // Usuarios sin pantalla de carga (ej. admin): edición dentro del mismo modal.
                abrirEdicionEnModal(id);
            }
        };
    }

    document.getElementById('modal-overlay').style.display   = 'flex';
};
window.cerrarModal = () => document.getElementById('modal-overlay').style.display = 'none';

// ══ EDICIÓN DE PARTE DESDE EL MODAL (usuarios sin pantalla de carga propia) ══
function abrirEdicionEnModal(id) {
    const p = state.partes.find(x => x.firestoreId === id);
    if (!p || !puedeEditarParte(p)) {
        showToast('No podés editar este parte', true);
        return;
    }

    document.getElementById('modal-edit-realizada').value   = p.realizada || '';
    document.getElementById('modal-edit-responsable').value = p.solicitante || '';
    cargarParo('modal-edit-paro', 'modal-edit-paro-min', p.paroProduccion, p.paroMinutos);
    document.getElementById('modal-edit-turno').value  = p.turno || 'mañana';
    document.getElementById('modal-edit-estado').value = p.estado === 'en-progreso' ? 'en-proceso' : (p.estado || 'pendiente');

    document.getElementById('modal-btn-editar-parte').style.display = 'none';
    document.getElementById('modal-edit-wrap').style.display = 'block';

    const btnGuardar  = document.getElementById('modal-edit-guardar');
    const btnCancelar = document.getElementById('modal-edit-cancelar');

    btnCancelar.onclick = () => cerrarModal();

    btnGuardar.onclick = async () => {
        const realizada   = document.getElementById('modal-edit-realizada').value.trim();
        const solicitante = document.getElementById('modal-edit-responsable').value.trim();
        const paroEd      = leerParo('modal-edit-paro', 'modal-edit-paro-min');
        if (!paroEd) return;
        const turno       = document.getElementById('modal-edit-turno').value;
        const estado      = document.getElementById('modal-edit-estado').value;

        if (!realizada) { showToast('Faltan datos obligatorios', true); return; }

        const original = state.partes.find(x => x.firestoreId === id);
        if (!puedeEditarParte(original)) {
            showToast('No podés editar este parte', true);
            return;
        }

        btnGuardar.disabled = true;
        btnGuardar.textContent = 'GUARDANDO...';
        try {
            await updateDoc(doc(db, COL_PARTES, id), {
                turno, realizada, solicitante, paroProduccion: paroEd.paroProduccion, paroMinutos: paroEd.paroMinutos, estado
            });
            showToast('✓ Parte actualizado correctamente');
            cerrarModal();
        } catch (e) {
            showToast('Error al guardar', true);
            console.error(e);
        } finally {
            btnGuardar.disabled = false;
            btnGuardar.textContent = 'GUARDAR CAMBIOS';
        }
    };
}

// ══ VER NOVEDAD ══
window.verNovedad = (id) => {
    const n = state.novedades.find(x => x.firestoreId === id);
    if (!n) return;
    const tipoLabel     = { problema:'⚠ PROBLEMA', observacion:'👁 OBSERVACIÓN', urgente:'🔴 URGENTE' };
    const resueltoLabel = { si: 'Sí, se resolvió', no: 'No se resolvió', 'en-curso': 'Se inició pero no se terminó' };
    document.getElementById('modal-nov-sector').textContent   = n.sector;
    document.getElementById('modal-nov-meta').textContent     = `${fechaHoraCarga(n)} · Por ${n.usuario}`;
    document.getElementById('modal-nov-desc').textContent     = n.descripcion;
    document.getElementById('modal-nov-resp').textContent     = n.responsable || '—';
    document.getElementById('modal-nov-paro-produccion').textContent = textoParo(n);
    document.getElementById('modal-nov-resuelto').textContent = (resueltoLabel[n.resuelto] || n.resuelto)
        + (n.usuarioActualizacion ? ` — actualizado por ${n.usuarioActualizacion}${n.fechaActualizacion ? ' · ' + new Date(n.fechaActualizacion).toLocaleString('es-AR') : ''}` : '');
    document.getElementById('modal-nov-turno').textContent    = (n.turno || '').toUpperCase();
    const tipoBadge = document.getElementById('modal-nov-tipo');
    tipoBadge.textContent = tipoLabel[n.tipo] || n.tipo;
    tipoBadge.className   = `modal-badge modal-badge-tipo ${n.tipo}`;

    state.novedadAbierta = id;
    renderComentariosNovedad(n);

    // Producción puede editar sus propias novedades
    const btnEdNov = document.getElementById('modal-nov-btn-editar');
    if (btnEdNov) {
        const puede = state.role === 'supervisor' && n.usuario === state.currentUser;
        btnEdNov.style.display = puede ? 'block' : 'none';
        btnEdNov.onclick = () => { cerrarModalNov(); editarNovedad(id); };
    }

    // Mantenimiento y visualizador pueden comentar y actualizar el estado
    const panelMtto = document.getElementById('modal-nov-mtto');
    if (panelMtto) {
        panelMtto.style.display = puedeGestionarNovedad() ? 'block' : 'none';
        document.getElementById('modal-nov-estado').value = n.resuelto || 'no';
        document.getElementById('modal-nov-comentario').value = '';
    }
    document.getElementById('modal-nov-overlay').style.display = 'flex';
};
window.cerrarModalNov = () => {
    state.novedadAbierta = null;
    document.getElementById('modal-nov-overlay').style.display = 'none';
};

function renderComentariosNovedad(n) {
    const el = document.getElementById('modal-nov-comentarios');
    if (!el) return;
    const coms = n.comentarios || [];
    if (!coms.length) { el.innerHTML = '<div class="nov-com-vacio">Sin comentarios.</div>'; return; }
    const esc = t => String(t ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    el.innerHTML = coms.map(c => `
        <div class="nov-com">
            <div class="nov-com-meta">${esc(c.usuario)} · ${c.fecha ? new Date(c.fecha).toLocaleString('es-AR') : '—'}</div>
            <div class="nov-com-texto">${esc(c.texto).replace(/\n/g, '<br>')}</div>
        </div>`).join('');
}

// Si el modal de la novedad está abierto y llegan cambios, se re-dibuja con los datos nuevos
function refrescarModalNovedad() {
    if (!state.novedadAbierta) return;
    const n = state.novedades.find(x => x.firestoreId === state.novedadAbierta);
    if (!n) return;
    const resueltoLabel = { si: 'Sí, se resolvió', no: 'No se resolvió', 'en-curso': 'Se inició pero no se terminó' };
    document.getElementById('modal-nov-resuelto').textContent = (resueltoLabel[n.resuelto] || n.resuelto)
        + (n.usuarioActualizacion ? ` — actualizado por ${n.usuarioActualizacion}${n.fechaActualizacion ? ' · ' + new Date(n.fechaActualizacion).toLocaleString('es-AR') : ''}` : '');
    renderComentariosNovedad(n);
}

// Mismo permiso que mantenimiento para comentar y actualizar el estado de una novedad
function puedeGestionarNovedad() {
    return state.role === 'mantenimiento' || state.role === 'visualizador';
}

// ══ MANTENIMIENTO / VISUALIZADOR: comentar / actualizar estado de una novedad de producción ══
document.getElementById('modal-nov-guardar')?.addEventListener('click', async () => {
    if (!puedeGestionarNovedad() || !state.novedadAbierta) return;
    const n = state.novedades.find(x => x.firestoreId === state.novedadAbierta);
    if (!n) return;

    const nuevoEstado = document.getElementById('modal-nov-estado').value;
    const texto = document.getElementById('modal-nov-comentario').value.trim();
    const cambioEstado = nuevoEstado !== n.resuelto;

    if (!cambioEstado && !texto) { showToast('No hay nada para guardar', true); return; }

    const btn = document.getElementById('modal-nov-guardar');
    btn.disabled = true;
    btn.textContent = 'GUARDANDO...';
    try {
        const cambios = {};
        if (cambioEstado) {
            cambios.resuelto = nuevoEstado;
            cambios.fechaActualizacion = Date.now();
            cambios.usuarioActualizacion = state.currentUser;
        }
        if (texto) {
            cambios.comentarios = arrayUnion({ usuario: state.currentUser, texto, fecha: Date.now() });
        }
        await updateDoc(doc(db, COL_NOVEDADES, state.novedadAbierta), cambios);
        document.getElementById('modal-nov-comentario').value = '';
        showToast('✓ Novedad actualizada');
    } catch (e) {
        showToast('Error al guardar', true);
        console.error(e);
    } finally {
        btn.disabled = false;
        btn.textContent = 'GUARDAR';
    }
});

// ══ KPIs ══
function actualizarKpis() {
    const el = id => document.getElementById(id);
    const arr = state.partesFiltrados;
    const enProceso = arr.filter(x => x.estado === 'en-proceso' || x.estado === 'en-progreso').length;
    if (el('kpi-total')) {
        el('kpi-total').textContent       = arr.length;
        el('kpi-completados').textContent = arr.filter(x => x.estado === 'completado').length;
        el('kpi-pendientes').textContent  = arr.filter(x => x.estado === 'pendiente').length;
        el('kpi-progreso').textContent    = enProceso;
    }
    actualizarKpisStats();
}

function actualizarKpisStats() {
    const el = id => document.getElementById(id);
    const arr = statsPartes();
    const enProceso = arr.filter(x => x.estado === 'en-proceso' || x.estado === 'en-progreso').length;
    if (el('kpi-total-s')) {
        el('kpi-total-s').textContent       = arr.length;
        el('kpi-completados-s').textContent = arr.filter(x => x.estado === 'completado').length;
        el('kpi-pendientes-s').textContent  = arr.filter(x => x.estado === 'pendiente').length;
        el('kpi-progreso-s').textContent    = enProceso;
    }
}

function actualizarKpisNov() {
    const el = id => document.getElementById(id);
    if (!el('kpi-nov-total')) return;
    const arr = statsNov();
    el('kpi-nov-total').textContent      = arr.length;
    el('kpi-nov-urgente').textContent    = arr.filter(x => x.tipo === 'urgente').length;
    el('kpi-nov-noresuelto').textContent = arr.filter(x => x.resuelto !== 'si').length;
}

// ══ FILTRO DE SECTORES (ESTADÍSTICAS) ══
// Sectores desmarcados: se ocultan en KPIs, gráficos y detalle de partes y novedades.
const statsSectOcultos = new Set();
const SECTOR_PALETA = ['#e8452c', '#f5b324', '#63b167', '#60a5fa', '#c084fc', '#2dd4bf', '#fb923c', '#f472b6', '#a3e635', '#38bdf8', '#facc15', '#94a3b8'];
const statsPartes = () => state.partesFiltrados.filter(p => !statsSectOcultos.has(p.sector));
const statsNov    = () => state.novedades.filter(n => !statsSectOcultos.has(n.sector));
const statsSectoresTodos = () => [...new Set([...state.partesFiltrados, ...state.novedades].map(x => x.sector).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));
// Color fijo por sector (según su lugar en la lista completa, no cambia al ocultar otros)
const sectorColor = s => SECTOR_PALETA[Math.max(0, statsSectoresTodos().indexOf(s)) % SECTOR_PALETA.length];

function renderStatsSectorChips() {
    const box = document.getElementById('stats-sector-chips');
    if (!box) return;
    const todos = statsSectoresTodos();
    // limpiar sectores que ya no existen
    [...statsSectOcultos].forEach(s => { if (!todos.includes(s)) statsSectOcultos.delete(s); });
    if (!todos.length) { box.innerHTML = '<span class="ssf-vacio">Sin sectores cargados todavía.</span>'; return; }
    const cuenta = s => state.partesFiltrados.filter(p => p.sector === s).length + state.novedades.filter(n => n.sector === s).length;
    box.innerHTML = todos.map(s => `
        <button type="button" class="ssf-chip${statsSectOcultos.has(s) ? ' off' : ''}" data-sector="${encodeURIComponent(s)}" aria-pressed="${!statsSectOcultos.has(s)}">
            <i style="background:${sectorColor(s)}"></i>${escaparHTML(s)}<em>${cuenta(s)}</em>
        </button>`).join('');
    const resumen = document.getElementById('stats-sector-resumen');
    if (resumen) resumen.textContent = statsSectOcultos.size ? `${todos.length - statsSectOcultos.size} de ${todos.length} sectores` : `Todos los sectores (${todos.length})`;
}

function refrescarStatsSectores() {
    actualizarKpisStats();
    actualizarKpisNov();
    renderCharts();
}

document.getElementById('stats-sector-chips')?.addEventListener('click', e => {
    const b = e.target.closest('.ssf-chip');
    if (!b) return;
    const s = decodeURIComponent(b.dataset.sector);
    if (statsSectOcultos.has(s)) statsSectOcultos.delete(s); else statsSectOcultos.add(s);
    refrescarStatsSectores();
});
document.getElementById('ssf-todos')?.addEventListener('click', () => { statsSectOcultos.clear(); refrescarStatsSectores(); });
document.getElementById('ssf-ninguno')?.addEventListener('click', () => { statsSectoresTodos().forEach(s => statsSectOcultos.add(s)); refrescarStatsSectores(); });

// ══ CHARTS ══
let charts = {};

// Lista detallada "POR SECTOR" (con barras y conteo), movida a ESTADÍSTICAS, al final.
function renderStatsSectoresList() {
    const el = document.getElementById('stats-sectores-list');
    if (!el) return;
    // Por sector: partes de mantenimiento + novedades de producción (con el estado que les dejó mantenimiento)
    const map = {};
    const get = s => map[s] || (map[s] = { partes: 0, nov: 0, si: 0, curso: 0, no: 0 });
    statsPartes().forEach(p => { get(p.sector).partes++; });
    statsNov().forEach(n => {
        const s = get(n.sector);
        s.nov++;
        if (n.resuelto === 'si') s.si++;
        else if (n.resuelto === 'en-curso') s.curso++;
        else s.no++;
    });
    const entries = Object.entries(map).sort((a, b) => (b[1].partes + b[1].nov) - (a[1].partes + a[1].nov));
    const max = entries[0] ? (entries[0][1].partes + entries[0][1].nov) || 1 : 1;
    const colorClasses = ['', 'amb', 'grn', 'blu'];
    if (!entries.length) { el.innerHTML = emptyMsg('Sin datos.'); return; }
    el.innerHTML = entries.map(([sector, s], i) => {
        const total = s.partes + s.nov;
        return `
        <div class="sb-bar-row sector-det">
            <div class="sb-bar-label"><span>${sector}</span><span>${total}</span></div>
            <div class="sb-bar-track">
                <div class="sb-bar-fill ${colorClasses[i % colorClasses.length]}" style="width:${Math.round((total/max)*100)}%"></div>
            </div>
            <div class="sector-det-chips">
                <span class="sdc">${s.partes} partes</span>
                ${s.nov ? `
                <span class="sdc">${s.nov} novedades</span>
                <span class="novedad-resuelto si">${s.si} RESUELTAS</span>
                <span class="novedad-resuelto en-curso">${s.curso} SE INICIÓ</span>
                <span class="novedad-resuelto no">${s.no} PENDIENTES</span>` : ''}
            </div>
        </div>`;
    }).join('');
}


function renderCharts() {
    Object.values(charts).forEach(c => c.destroy());
    charts = {};
    renderStatsSectorChips();
    renderStatsSectoresList();
    const gridColor   = '#40444b55';
    const tickStyle   = { color: '#8e9297', font: { family: 'DM Mono', size: 10 } };
    const legendStyle = { labels: { color: '#8e9297', font: { family: 'DM Mono', size: 11 }, padding: 16, boxWidth: 12 } };

    const partes = statsPartes();
    const novs   = statsNov();
    const esEnProceso = x => x.estado === 'en-proceso' || x.estado === 'en-progreso';
    const sectoresDe = arr => [...new Set(arr.map(x => x.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

    // Barras apiladas: una serie por sector (detalle por sector en cada categoría)
    const seriesPorSector = (arr, cats) => sectoresDe(arr).map(sec => ({
        label: sec,
        data: cats.map(c => arr.filter(x => x.sector === sec && c.match(x)).length),
        backgroundColor: sectorColor(sec) + '99', borderColor: sectorColor(sec), borderWidth: 1, borderRadius: 2
    }));
    // Barras apiladas: una serie por categoría (estado / tipo) en cada sector
    const seriesPorCategoria = (arr, sectores, cats) => cats.map(c => ({
        label: c.label,
        data: sectores.map(s => arr.filter(x => x.sector === s && c.match(x)).length),
        backgroundColor: c.bg, borderColor: c.bd, borderWidth: 1, borderRadius: 2
    }));
    const opcionesApiladas = () => ({
        interaction: { mode: 'index', intersect: false },
        plugins: {
            legend: legendStyle,
            tooltip: { filter: it => it.parsed.y > 0, callbacks: { footer: its => its.length > 1 ? 'Total: ' + its.reduce((a, i) => a + i.parsed.y, 0) : '' } }
        },
        scales: {
            x: { stacked: true, ticks: tickStyle, grid: { color: gridColor } },
            y: { stacked: true, ticks: { ...tickStyle, stepSize: 1 }, grid: { color: gridColor }, beginAtZero: true }
        }
    });

    const ESTADOS = [
        { label: 'Completado', match: x => x.estado === 'completado', bg: '#2d4a2e', bd: '#63b167' },
        { label: 'Pendiente',  match: x => x.estado === 'pendiente',  bg: '#66261d', bd: '#ff6b57' },
        { label: 'En proceso', match: esEnProceso,                    bg: '#5c4a14', bd: '#f5b324' }
    ];
    const TIPOS = [
        { label: 'Urgente',     match: x => x.tipo === 'urgente',     bg: '#66261d', bd: '#ff6b57' },
        { label: 'Problema',    match: x => x.tipo === 'problema',    bg: '#5c4a14', bd: '#f5b324' },
        { label: 'Observación', match: x => x.tipo === 'observacion', bg: '#1e3a5f', bd: '#60a5fa' }
    ];

    // PARTES · por sector (apilado por estado)
    const cSec = document.getElementById('chart-sectores');
    if (cSec) {
        const sectores = sectoresDe(partes);
        charts.sectores = new Chart(cSec, {
            type: 'bar',
            data: { labels: sectores, datasets: seriesPorCategoria(partes, sectores, ESTADOS) },
            options: opcionesApiladas()
        });
    }

    // PARTES · por estado (apilado por sector)
    const cEst = document.getElementById('chart-estados');
    if (cEst) {
        charts.estados = new Chart(cEst, {
            type: 'bar',
            data: { labels: ESTADOS.map(e => e.label), datasets: seriesPorSector(partes, ESTADOS) },
            options: opcionesApiladas()
        });
    }

    // NOVEDADES · por tipo (apilado por sector)
    const cTipo = document.getElementById('chart-tipos');
    if (cTipo) {
        charts.tipos = new Chart(cTipo, {
            type: 'bar',
            data: { labels: TIPOS.map(t => t.label), datasets: seriesPorSector(novs, TIPOS) },
            options: opcionesApiladas()
        });
    }

    // NOVEDADES · por sector (apilado por estado; el estado lo actualiza mantenimiento)
    const cNovSec = document.getElementById('chart-nov-sectores');
    if (cNovSec) {
        const sectores = sectoresDe(novs);
        const NOV_ESTADOS = [
            { label: 'Resuelto',  match: n => n.resuelto === 'si',        bg: '#2d4a2e', bd: '#63b167' },
            { label: 'Se inició', match: n => n.resuelto === 'en-curso',  bg: '#5c4a14', bd: '#f5b324' },
            { label: 'Pendiente', match: n => n.resuelto !== 'si' && n.resuelto !== 'en-curso', bg: '#66261d', bd: '#ff6b57' }
        ];
        charts.novSectores = new Chart(cNovSec, {
            type: 'bar',
            data: { labels: sectores, datasets: seriesPorCategoria(novs, sectores, NOV_ESTADOS) },
            options: opcionesApiladas()
        });
    }
    plRenderCharts();
}
// ══ PLANILLAS DE CONTROL (Frío · Caldera e instalaciones · Cámara de fermentado) ══
const COL_PLANILLAS = "planillas";

const PLANILLAS = {
    frio: {
        titulo: 'Equipo de Frío',
        grupos: [{ campos: [
            { k: 'tempSet',        l: 'Temperatura Set',            u: '°C' },
            { k: 'tempMedida',     l: 'Temperatura Medida',         u: '°C' },
            { k: 'tempCabezal1',   l: 'Temperatura Cabezal 1',      u: '°C' },
            { k: 'tempCabezal2',   l: 'Temperatura Cabezal 2',      u: '°C' },
            { k: 'consumoGlicol',  l: 'Consumo Bomba Glicol',       u: 'A'  },
            { k: 'tempGlicol',     l: 'Temperatura Bomba Glicol',   u: '°C' },
            { k: 'consumoMotor',   l: 'Consumo de Motor',           u: 'A'  }
        ]}]
    },
    caldera: {
        titulo: 'Caldera e Instalaciones',
        grupos: [
            { titulo: 'Caldera Ingea', campos: [
                { k: 'pGas',       l: 'Presión de Gas',          u: 'bar' },
                { k: 'pBomba',     l: 'Presión de Bomba',        u: 'bar' },
                { k: 'pArranque',  l: 'Presión de Arranque',     u: 'bar' },
                { k: 'tArranque',  l: 'Temperatura de Arranque', u: '°C'  },
                { k: 'pCorte',     l: 'Presión de Corte',        u: 'bar' },
                { k: 'tCorte',     l: 'Temperatura de Corte',    u: '°C'  }
            ]},
            { titulo: 'Ablandadores de Agua', campos: [
                { k: 'ablNroEquipo', l: 'N° de Equipo / Tacho', t: 'text' },
                { k: 'ablDureza',    l: 'Dureza',               u: 'mg/l' },
                { k: 'ablEstadoSal', l: 'Estado de Sal / General', t: 'text' },
                { k: 'ablAgregaSal', l: '¿Agrega sal?',         t: 'yn' },
                { k: 'ablRealizo',   l: 'Estado / Realizó',     t: 'text' }
            ]},
            { titulo: 'Preparación de Sorbato', campos: [
                { k: 'sorAgua',    l: 'Agua',           u: 'L'  },
                { k: 'sorSorbato', l: 'Sorbato',        u: 'kg' },
                { k: 'sorCitrico', l: 'Cítrico' },
                { k: 'sorAlcohol', l: 'Alcohol',        u: 'L'  },
                { k: 'sorHoras',   l: 'Horas',          u: 'h'  },
                { k: 'sorAgrega',  l: '¿Agrega?',       t: 'yn' }
            ]}
        ]
    },
    fermentado: {
        titulo: 'Cámara de Fermentado',
        grupos: [
            { titulo: 'Mediciones manuales (psicrométricas)', campos: [
                { k: 'bulboSeco',   l: 'Temperatura Bulbo Seco',   u: '°C' },
                { k: 'bulboHumedo', l: 'Temperatura Bulbo Húmedo', u: '°C' },
                { k: 'hrManual',    l: 'H.R. % (calculada, editable)', u: '%' }
            ]},
            { titulo: 'Panel View', campos: [
                { k: 'panelTemp', l: 'Temperatura Panel', u: '°C' },
                { k: 'panelHr',   l: 'H.R. % Panel',      u: '%'  }
            ]},
            { titulo: 'Seteos', campos: [
                { k: 'seteoTemp', l: 'Seteo Temperatura', u: '°C' },
                { k: 'seteoHr',   l: 'Seteo H.R. %',      u: '%'  }
            ]}
        ]
    },
    horno: {
        titulo: 'Horno',
        grupos: [
            { titulo: 'Zona 1 — Cámaras y Quemador', campos: [
                { k: 'tComb1',   l: 'Temperatura Cámara Combustión', u: '°C' },
                { k: 'alComb1',  l: 'Alarma Cámara Combustión',      u: '°C' },
                { k: 'tCocc1',   l: 'Temperatura Cámara Cocción',    u: '°C' },
                { k: 'spTemp1',  l: 'Setpoint Temperatura',          u: '°C' },
                { k: 'spQuem1',  l: 'Alarma Quemador (Set point +)', u: '°C' },
                { k: 'turbina1', l: 'Velocidad Turbina de Recirculación', u: 'rpm' }
            ]},
            { titulo: 'Zona 1 — Clapeta 1', campos: [
                { k: 'clapSp1',    l: 'Set Point Clapeta 1',        u: '°C' },
                { k: 'clapTemp1',  l: 'Temperatura Clapeta 1',      u: '°C' },
                { k: 'clapSpCam1', l: 'SP Cámara (Clapeta 1)',      u: '°C' },
                { k: 'clapAper1',  l: 'Apertura Clapeta 1',         u: '%'  }
            ]},
            { titulo: 'Zona 2 — Cámaras y Quemador', campos: [
                { k: 'tComb2',   l: 'Temperatura Cámara Combustión', u: '°C' },
                { k: 'alComb2',  l: 'Alarma Cámara Combustión',      u: '°C' },
                { k: 'tCocc2',   l: 'Temperatura Cámara Cocción',    u: '°C' },
                { k: 'spTemp2',  l: 'Setpoint Temperatura',          u: '°C' },
                { k: 'spQuem2',  l: 'Alarma Quemador (Set point +)', u: '°C' },
                { k: 'turbina2', l: 'Velocidad Turbina de Recirculación', u: 'rpm' }
            ]},
            { titulo: 'Zona 2 — Clapeta 2', campos: [
                { k: 'clapSp2',    l: 'Set Point Clapeta 2',        u: '°C' },
                { k: 'clapTemp2',  l: 'Temperatura Clapeta 2',      u: '°C' },
                { k: 'clapSpCam2', l: 'SP Cámara (Clapeta 2)',      u: '°C' },
                { k: 'clapAper2',  l: 'Apertura Clapeta 2',         u: '%'  }
            ]}
        ]
    }
};

function plAhora() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return { fecha: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hora: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

function plCampoHtml(tipo, c) {
    const id = `pl-${tipo}-${c.k}`;
    if (c.t === 'yn') {
        return `<div class="field"><label>${c.l}</label><div class="pl-yn">
            <label><input type="radio" name="${id}" value="SI"><span>SÍ</span></label>
            <label><input type="radio" name="${id}" value="NO"><span>NO</span></label></div></div>`;
    }
    const esNum = c.t !== 'text';
    // Numéricos: type="text" + inputmode="decimal" (el type="number" no deja escribir "-" ni "," en muchos celulares).
    // El botón ± permite el signo menos en teclados que no lo traen (ej. iPhone).
    const attrs = esNum ? 'type="text" inputmode="decimal" autocomplete="off" data-num="1"' : 'type="text"';
    const unidad = c.u ? `<em class="pl-unit">${c.u}</em>` : '';
    const signo = esNum ? `<button type="button" class="pl-sign" tabindex="-1" aria-label="Cambiar signo (+/-)" data-sign-for="${id}">±</button>` : '';
    return `<div class="field"><label for="${id}">${c.l}</label>
        <div class="pl-input${c.u ? ' has-unit' : ''}${esNum ? ' has-sign' : ''}"><input ${attrs} id="${id}">${signo}${unidad}</div></div>`;
}


// Entrada numérica: permite dígitos, un signo "-" inicial y un solo separador decimal (, o .)
function plLimpiarNumero(v) {
    v = v.replace(/[^0-9.,\-\u2212]/g, '').replace(/\u2212/g, '-');
    const neg = v.startsWith('-');
    v = v.replace(/-/g, '');
    const m = v.match(/[.,]/);
    if (m) { const i = v.indexOf(m[0]); v = v.slice(0, i + 1) + v.slice(i + 1).replace(/[.,]/g, ''); }
    return (neg ? '-' : '') + v;
}
document.addEventListener('input', e => {
    const el = e.target;
    if (!el.matches || !el.matches('input[data-num]')) return;
    const limpio = plLimpiarNumero(el.value);
    if (limpio !== el.value) el.value = limpio;
});
document.addEventListener('click', e => {
    const b = e.target.closest?.('.pl-sign');
    if (!b) return;
    const inp = document.getElementById(b.dataset.signFor);
    inp.value = inp.value.startsWith('-') ? inp.value.slice(1) : '-' + inp.value;
    inp.focus();
    inp.dispatchEvent(new Event('input', { bubbles: true }));
});

function plRenderForms() {
    document.querySelectorAll('[data-pl-form]').forEach(box => {
        const tipo = box.dataset.plForm;
        const cfg = PLANILLAS[tipo];
        const generales = `<div class="form-grid">
            <div class="field"><label>Fecha</label><input type="text" id="pl-${tipo}-fecha" class="pl-auto" readonly tabindex="-1" aria-readonly="true"></div>
            <div class="field"><label>Hora</label><input type="text" id="pl-${tipo}-hora" class="pl-auto" readonly tabindex="-1" aria-readonly="true"></div>
            <div class="field full"><label>Nombre / Responsable</label><input type="text" id="pl-${tipo}-responsable" class="pl-auto" readonly tabindex="-1" aria-readonly="true"></div></div>`;
        const grupos = cfg.grupos.map(g => `${g.titulo ? `<div class="card-title pl-grupo">${g.titulo}</div>` : ''}
            <div class="form-grid">${g.campos.map(c => plCampoHtml(tipo, c)).join('')}</div>`).join('');
        box.innerHTML = generales + grupos;
    });
    // % HR automática desde bulbo seco / húmedo (fórmula psicrométrica, ~1013 hPa)
    ['bulboSeco', 'bulboHumedo'].forEach(k => {
        document.getElementById(`pl-fermentado-${k}`).addEventListener('input', plCalcHr);
    });
}

function plCalcHr() {
    const td = parseFloat(document.getElementById('pl-fermentado-bulboSeco').value.replace(',', '.'));
    const tw = parseFloat(document.getElementById('pl-fermentado-bulboHumedo').value.replace(',', '.'));
    const out = document.getElementById('pl-fermentado-hrManual');
    if (isNaN(td) || isNaN(tw) || tw > td) { return; }
    const es = t => 6.112 * Math.exp(17.62 * t / (243.12 + t));
    const e = es(tw) - 0.00066 * (1 + 0.00115 * tw) * 1013.25 * (td - tw);
    out.value = Math.max(0, Math.min(100, (e / es(td)) * 100)).toFixed(0);
}

// Fecha, hora y responsable son automáticos (solo lectura): se muestran en formato
// local y se refrescan solos; al guardar se vuelven a tomar del reloj y de la sesión.
function plFmtFecha(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }

function plPrefill() {
    const { fecha, hora } = plAhora();
    Object.keys(PLANILLAS).forEach(tipo => {
        const f = document.getElementById(`pl-${tipo}-fecha`);
        const h = document.getElementById(`pl-${tipo}-hora`);
        const r = document.getElementById(`pl-${tipo}-responsable`);
        if (f) f.value = plFmtFecha(fecha);
        if (h) h.value = hora;
        if (r) r.value = state.currentUser || '';
    });
}
setInterval(plPrefill, 15000);

function plReset(tipo) {
    PLANILLAS[tipo].grupos.forEach(g => g.campos.forEach(c => {
        if (c.t === 'yn') document.querySelectorAll(`input[name="pl-${tipo}-${c.k}"]`).forEach(r => r.checked = false);
        else document.getElementById(`pl-${tipo}-${c.k}`).value = '';
    }));
    plPrefill();
}

async function plGuardar(tipo, btn) {
    const g = id => document.getElementById(`pl-${tipo}-${id}`).value.trim();
    const { fecha, hora } = plAhora();               // automáticos: del reloj al momento de guardar
    const responsable = state.currentUser || '';     // automático: usuario logueado
    if (!responsable) { showToast('No se pudo identificar al usuario', true); return; }

    const datos = {}, invalidos = [];
    PLANILLAS[tipo].grupos.forEach(grp => grp.campos.forEach(c => {
        const v = c.t === 'yn'
            ? (document.querySelector(`input[name="pl-${tipo}-${c.k}"]:checked`)?.value || '')
            : g(c.k);
        if (v === '') return;
        if (c.t === 'text' || c.t === 'yn') { datos[c.k] = v; return; }
        const n = Number(v.replace(',', '.'));
        if (!isFinite(n)) { invalidos.push(c.l); return; }
        datos[c.k] = n;
    }));
    if (invalidos.length) { showToast(`Valor inválido en: ${invalidos.join(', ')}`, true); return; }
    if (!Object.keys(datos).length) { showToast('No cargaste ningún dato', true); return; }

    btn.disabled = true; btn.textContent = 'GUARDANDO...';
    try {
        await addDoc(collection(db, COL_PLANILLAS), {
            tipo, fecha, hora, responsable, datos,
            usuario: state.currentUser, timestamp: Date.now()
        });
        showToast('✓ Control registrado correctamente');
        plReset(tipo);
    } catch (e) {
        showToast('Error al guardar', true); console.error(e);
    } finally {
        btn.disabled = false; btn.textContent = 'REGISTRAR CONTROL';
    }
}

let planillas = [], planillasUnsub = null;

function plSuscribir() {
    if (planillasUnsub) return;
    planillasUnsub = onSnapshot(query(collection(db, COL_PLANILLAS), orderBy('timestamp', 'desc')), snap => {
        planillas = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
        plRenderHistorial(''); plRenderHistorial('admin-');
        if (document.getElementById('chart-pl-frio')) renderCharts();
    }, e => console.error(e));
}

function plRenderHistorial(prefix = '') {
    const tEl = document.getElementById(`${prefix}pl-filtro-tipo`);
    if (!tEl) return;
    const tipo = tEl.value;
    const fecha = document.getElementById(`${prefix}pl-filtro-fecha`).value;
    const lista = planillas.filter(p => (!tipo || p.tipo === tipo) && (!fecha || p.fecha === fecha));
    const box = document.getElementById(`${prefix}pl-historial-lista`);
    if (!lista.length) { box.innerHTML = '<div class="card">Sin registros.</div>'; return; }
    box.innerHTML = lista.map(p => {
        const cfg = PLANILLAS[p.tipo];
        if (!cfg) return '';
        const [y, m, d] = (p.fecha || '').split('-');
        const grupos = cfg.grupos.map(g => {
            const filas = g.campos.filter(c => p.datos?.[c.k] !== undefined).map(c =>
                `<div class="pl-fila"><span>${c.l}</span><b>${escaparHTML(p.datos[c.k])}${c.u ? ' ' + c.u : ''}</b></div>`).join('');
            return filas ? `${g.titulo ? `<div class="card-title pl-grupo">${g.titulo}</div>` : ''}${filas}` : '';
        }).join('');
        return `<div class="card"><div class="card-title">${cfg.titulo} · ${d}/${m}/${y} ${escaparHTML(p.hora)} · ${escaparHTML(p.responsable)}</div>${grupos}</div>`;
    }).join('');
}

plRenderForms();
initParoMin();
document.querySelectorAll('[data-pl-save]').forEach(b => b.addEventListener('click', () => plGuardar(b.dataset.plSave, b)));
['', 'admin-'].forEach(pre => {
    document.getElementById(`${pre}pl-filtro-tipo`)?.addEventListener('change', () => plRenderHistorial(pre));
    document.getElementById(`${pre}pl-filtro-fecha`)?.addEventListener('change', () => plRenderHistorial(pre));
});
document.getElementById('pl-rango')?.addEventListener('change', () => plRenderCharts());
document.querySelector('[data-ctab="tab-planillas"]')?.addEventListener('click', plPrefill);
document.addEventListener('parted:subviewchange', e => {
    if (e.detail?.groupId !== 'tab-planillas') return;
    plPrefill();
    if (e.detail.targetId === 'tab-pl-historial') plSuscribir();
});

// ── Gráficos de planillas (ESTADÍSTICAS) ──
// Cada gráfico: planilla de origen (tipo), canvas y series. y: 'y' (eje izq.) o 'y2' (eje der.)
const PL_CHARTS = [
    { id: 'frio', tipo: 'frio', series: [
        { k: 'tempMedida',    l: 'Temperatura medida',        c: '#4285f4' },
        { k: 'tempCabezal1',  l: 'Temperatura en cabezal 1',  c: '#ea4335' },
        { k: 'tempCabezal2',  l: 'Temperatura en cabezal 2',  c: '#fbbc04' },
        { k: 'consumoGlicol', l: 'Consumo bomba glicol',      c: '#34a853' },
        { k: 'tempGlicol',    l: 'Temperatura bomba glicol',  c: '#ff6d01' },
        { k: 'consumoMotor',  l: 'Consumo de motor',          c: '#46bdc6' }
    ]},
    { id: 'caldera-ingea', tipo: 'caldera', y1: 'Presión (bar)', y2: 'Temperatura (°C)', series: [
        { k: 'pGas',      l: 'Presión de gas (bar)',          c: '#4285f4' },
        { k: 'pBomba',    l: 'Presión de bomba (bar)',        c: '#34a853' },
        { k: 'pArranque', l: 'Presión de arranque (bar)',     c: '#fbbc04' },
        { k: 'pCorte',    l: 'Presión de corte (bar)',        c: '#46bdc6' },
        { k: 'tArranque', l: 'Temp. de arranque (°C)',        c: '#ff6d01', y: 'y2' },
        { k: 'tCorte',    l: 'Temp. de corte (°C)',           c: '#ea4335', y: 'y2' }
    ]},
    { id: 'caldera-ablandadores', tipo: 'caldera', y1: 'Dureza (mg/l)', cero: true,
      porEquipo: 'ablNroEquipo',
      extra: [
        { k: 'ablNroEquipo', l: 'Equipo / Tacho' },
        { k: 'ablEstadoSal', l: 'Estado de sal / general' },
        { k: 'ablAgregaSal', l: '¿Agrega sal?' },
        { k: 'ablRealizo',   l: 'Estado / Realizó' }
      ],
      series: [
        { k: 'ablDureza', l: 'Dureza (mg/l)', c: '#4285f4' }
    ]},
    { id: 'caldera-sorbato', tipo: 'caldera', y1: 'Agua / Alcohol (L)', y2: 'Sorbato (kg) · Cítrico · Horas', series: [
        { k: 'sorAgua',    l: 'Agua (L)',     c: '#4285f4' },
        { k: 'sorAlcohol', l: 'Alcohol (L)',  c: '#ea4335' },
        { k: 'sorSorbato', l: 'Sorbato (kg)', c: '#34a853', y: 'y2' },
        { k: 'sorCitrico', l: 'Cítrico',      c: '#fbbc04', y: 'y2' },
        { k: 'sorHoras',   l: 'Horas (h)',    c: '#ff6d01', y: 'y2' }
    ]},
    { id: 'fermentado', tipo: 'fermentado', series: [
        { k: 'bulboHumedo', l: 'Temp. bulbo húmedo',            c: '#ff9900' },
        { k: 'hrManual',    l: 'H.R. % tabla psicrométrica',    c: '#ea4335' },
        { k: 'panelTemp',   l: 'Temp. panel',                   c: '#fbbc04' },
        { k: 'panelHr',     l: 'H.R. % panel',                  c: '#34a853' },
        { k: 'seteoTemp',   l: 'Seteo temperatura',             c: '#ff6d01' },
        { k: 'seteoHr',     l: 'Seteo H.R. %',                  c: '#46bdc6' }
    ]},
    { id: 'horno-z1', tipo: 'horno', y1: 'Temperatura (°C)', y2: 'Apertura (%) · Turbina (rpm)', series: [
        { k: 'tComb1',    l: 'Temp. cámara combustión (°C)', c: '#ea4335' },
        { k: 'alComb1',   l: 'Alarma cámara combustión (°C)', c: '#ff6d01' },
        { k: 'tCocc1',    l: 'Temp. cámara cocción (°C)',     c: '#4285f4' },
        { k: 'spTemp1',   l: 'Setpoint temperatura (°C)',     c: '#46bdc6' },
        { k: 'clapTemp1', l: 'Temp. clapeta 1 (°C)',         c: '#fbbc04' },
        { k: 'clapSp1',   l: 'Set point clapeta 1 (°C)',     c: '#9c27b0' },
        { k: 'clapAper1', l: 'Apertura clapeta 1 (%)',       c: '#34a853', y: 'y2' },
        { k: 'turbina1',  l: 'Velocidad turbina recirculación (rpm)', c: '#795548', y: 'y2' }
    ]},
    { id: 'horno-z2', tipo: 'horno', y1: 'Temperatura (°C)', y2: 'Apertura (%) · Turbina (rpm)', series: [
        { k: 'tComb2',    l: 'Temp. cámara combustión (°C)', c: '#ea4335' },
        { k: 'alComb2',   l: 'Alarma cámara combustión (°C)', c: '#ff6d01' },
        { k: 'tCocc2',    l: 'Temp. cámara cocción (°C)',     c: '#4285f4' },
        { k: 'spTemp2',   l: 'Setpoint temperatura (°C)',     c: '#46bdc6' },
        { k: 'clapTemp2', l: 'Temp. clapeta 2 (°C)',         c: '#fbbc04' },
        { k: 'clapSp2',   l: 'Set point clapeta 2 (°C)',     c: '#9c27b0' },
        { k: 'clapAper2', l: 'Apertura clapeta 2 (%)',       c: '#34a853', y: 'y2' },
        { k: 'turbina2',  l: 'Velocidad turbina recirculación (rpm)', c: '#795548', y: 'y2' }
    ]}
];

const PL_COLORES = ['#4285f4', '#ea4335', '#34a853', '#fbbc04', '#ff6d01', '#46bdc6', '#9c27b0', '#795548'];

function plRenderCharts() {
    const rango = parseInt(document.getElementById('pl-rango')?.value ?? '30', 10);
    const desde = rango ? Date.now() - rango * 86400000 : 0;
    const gridColor = '#40444b55';
    const tick = { color: '#8e9297', font: { family: 'DM Mono', size: 10 } };
    const tituloEje = t => ({ display: true, text: t, color: '#8e9297', font: { family: 'DM Mono', size: 10 } });

    PL_CHARTS.forEach(cfg => {
        const cv = document.getElementById(`chart-pl-${cfg.id}`);
        if (!cv) return;
        const key = 'pl' + cfg.id;
        if (charts[key]) { charts[key].destroy(); delete charts[key]; }

        // Solo registros que tienen algún dato de este gráfico (la planilla de Caldera guarda
        // Ingea + Ablandadores + Sorbato juntos y cada carga puede traer solo una parte)
        const regs = planillas
            .filter(p => p.tipo === cfg.tipo && p.fecha && new Date(`${p.fecha}T${p.hora || '00:00'}`).getTime() >= desde
                && cfg.series.some(s => typeof p.datos?.[s.k] === 'number'))
            .sort((a, b) => `${a.fecha}T${a.hora}`.localeCompare(`${b.fecha}T${b.hora}`));

        const labels = regs.map(p => {
            const [y, m, d] = p.fecha.split('-');
            return `${d}/${m} ${p.hora || ''}`.trim();
        });
        let seriesCfg = cfg.series.map(s => ({ ...s, eq: null }));
        if (cfg.porEquipo) {
            // Una línea por equipo / tacho (cada ablandador tiene su propia dureza)
            const eqKey = p => String(p.datos?.[cfg.porEquipo] ?? '').trim();
            const equipos = new Map();
            regs.forEach(p => { const k = eqKey(p).toLowerCase(); if (!equipos.has(k)) equipos.set(k, eqKey(p) || 'Sin equipo'); });
            const base = cfg.series[0];
            seriesCfg = [...equipos.entries()].map(([k, nombre], i) => ({
                ...base, eq: k, l: `${nombre} · ${base.l}`, c: PL_COLORES[i % PL_COLORES.length]
            }));
        }
        const datasets = seriesCfg.map(s => ({
            label: s.l,
            data: regs.map(p => {
                if (s.eq !== null && String(p.datos?.[cfg.porEquipo] ?? '').trim().toLowerCase() !== s.eq) return null;
                return typeof p.datos?.[s.k] === 'number' ? p.datos[s.k] : null;
            }),
            borderColor: s.c, backgroundColor: s.c, yAxisID: s.y || 'y',
            borderWidth: 1.5, pointRadius: 3, pointHoverRadius: 5, tension: .2, spanGaps: true
        })).filter(d => d.data.some(v => v !== null));

        const usaY2 = datasets.some(d => d.yAxisID === 'y2');
        const scales = {
            x: { ticks: { ...tick, maxRotation: 90, minRotation: 60, autoSkip: true, maxTicksLimit: 40 }, grid: { color: gridColor } },
            y: { position: 'left', ticks: tick, grid: { color: gridColor }, ...(cfg.cero ? { beginAtZero: true } : {}), ...(cfg.y1 ? { title: tituloEje(cfg.y1) } : {}) }
        };
        if (usaY2) scales.y2 = { position: 'right', ticks: tick, grid: { drawOnChartArea: false }, ...(cfg.y2 ? { title: tituloEje(cfg.y2) } : {}) };

        charts[key] = new Chart(cv, {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true, maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'bottom', labels: { color: '#8e9297', font: { family: 'DM Mono', size: 11 }, padding: 14, boxWidth: 12 } },
                    tooltip: cfg.extra ? { callbacks: { afterBody: its => {
                        const p = regs[its[0]?.dataIndex];
                        if (!p) return '';
                        return cfg.extra.filter(e => p.datos?.[e.k] !== undefined && p.datos[e.k] !== '')
                            .map(e => `${e.l}: ${p.datos[e.k]}`).concat(p.responsable ? [`Responsable: ${p.responsable}`] : []);
                    } } } : {}
                },
                scales
            }
        });
    });
}
