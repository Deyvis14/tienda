import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const { db } = window.FIREBASE_DB || {};

// CAMBIA ESTA CONTRASEÑA POR LA QUE TÚ QUIERAS USAR PARA ENTRAR COMO ADMINISTRADOR
const CLAVE_ADMIN = "admin1234";

// CATÁLOGO INICIAL (se guarda automáticamente en Firestore si "productos" está vacío)
const PRODUCTOS_INICIALES = [
  { id: 1, nombre: "Chapa Pomo Bola Dormitorio", categoria: "dormitorio", acabado: "Acero Inoxidable Satinado", precio: 45.00, precioOferta: 35.00, stock: 20, icono: "🚪" },
  { id: 2, nombre: "Chapa Manija Tubular Dormitorio", categoria: "dormitorio", acabado: "Negro Mate", precio: 78.00, precioOferta: null, stock: 15, icono: "🔐" },
  { id: 3, nombre: "Chapa Pomo Baño con Seguro Interior", categoria: "bano", acabado: "Cromo Brillante", precio: 38.00, precioOferta: 29.00, stock: 25, icono: "🚿" },
  { id: 4, nombre: "Chapa Manija Baño Ranura Emergencia", categoria: "bano", acabado: "Acero Cepillado", precio: 65.00, precioOferta: null, stock: 12, icono: "🛁" },
  { id: 5, nombre: "Manija de Interior Roseta Cuadrada", categoria: "manijas", acabado: "Negro Mate Moderno", precio: 85.00, precioOferta: 66.00, stock: 18, icono: "🛠️" },
  { id: 6, nombre: "Manija de Interior Clásica Curva", categoria: "manijas", acabado: "Bronce Antiguo", precio: 72.00, precioOferta: null, stock: 10, icono: "✨" },
  { id: 7, nombre: "Cerrojo Seguridad Llave-Mariposa", categoria: "cerrojos", acabado: "Acero Inoxidable", precio: 55.00, precioOferta: 44.00, stock: 22, icono: "🔒" },
  { id: 8, nombre: "Cerrojo Doble Cilindro Alta Seguridad", categoria: "cerrojos", acabado: "Níquel Satinado", precio: 95.00, precioOferta: null, stock: 14, icono: "🛡️" }
];

const ADMIN_SESSION_DATA = {
  nombre: "Administrador",
  email: "admin@local.tienda",
  rol: "admin",
  telefono: "973 601 242",
  direccion: "Tienda Central"
};

let productos = [];
let usuarios = [];
let pedidos = [];
let usuarioActual = JSON.parse(localStorage.getItem("tienda_sesion_v2")) || null;
if (usuarioActual && usuarioActual.rol === "admin") {
  usuarioActual = { ...ADMIN_SESSION_DATA };
}
let carrito = JSON.parse(localStorage.getItem("tienda_carrito_v2")) || [];

let categoriaActual = "todos";
let modoAuth = "login";
let tabAdminActual = "pendientes";
let productoSeleccionadoId = null;

function normalizarEstadoPedido(estado) {
  return String(estado || "pendiente").trim().toLowerCase() === "hecho"
    ? "hecho"
    : "pendiente";
}

document.addEventListener("DOMContentLoaded", async () => {
  if (!db) {
    console.error("Firestore no está inicializado.");
    alert("No se pudo conectar con Firestore. Revisa tu conexión o recarga la página.");
    return;
  }
  actualizarUIUsuario();
  actualizarCarritoUI();
  await sembrarProductosSiVacio();
  iniciarEscuchasFirestore();
});

async function sembrarProductosSiVacio() {
  const snap = await getDocs(collection(db, "productos"));
  if (snap.empty) {
    for (const prod of PRODUCTOS_INICIALES) {
      await setDoc(doc(db, "productos", String(prod.id)), prod);
    }
  }
}

function iniciarEscuchasFirestore() {
  onSnapshot(collection(db, "productos"), (snapshot) => {
    productos = snapshot.docs.map(d => {
      const data = d.data();
      return {
        ...data,
        id: Number(data.id) || d.id
      };
    });
    sincronizarCarritoConCatalogo();
    guardarEstadoLocal();
    renderizarOfertas();
    renderizarProductos();
    actualizarCarritoUI();
    if (!document.getElementById("vista-admin").classList.contains("hidden")) {
      renderizarPanelAdmin();
    }
  });

  onSnapshot(collection(db, "usuarios"), (snapshot) => {
    usuarios = snapshot.docs.map(d => d.data());
  });

  onSnapshot(collection(db, "pedidos"), (snapshot) => {
    pedidos = snapshot.docs
      .map(d => {
        const data = d.data();
        return {
          ...data,
          id: data.id || d.id,
          estado: normalizarEstadoPedido(data.estado),
          items: Array.isArray(data.items) ? data.items : [],
          total: Number(data.total) || 0,
          clienteNombre: data.clienteNombre || "Cliente",
          clienteTelefono: data.clienteTelefono || "Sin teléfono",
          clienteDireccion: data.clienteDireccion || data.direccion || "Sin dirección",
          fecha: data.fecha || data.creadoEn || ""
        };
      })
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (!document.getElementById("vista-mis-pedidos").classList.contains("hidden")) {
      renderizarMisPedidos();
    }
    if (!document.getElementById("vista-admin").classList.contains("hidden")) {
      renderizarPanelAdmin();
    }
  });
}

function guardarEstadoLocal() {
  localStorage.setItem("tienda_sesion_v2", JSON.stringify(usuarioActual));
  localStorage.setItem("tienda_carrito_v2", JSON.stringify(carrito));
}

function sincronizarCarritoConCatalogo() {
  if (!productos.length) return;
  carrito = carrito
    .map(item => {
      const prod = productos.find(p => String(p.id) === String(item.id));
      if (!prod || prod.stock <= 0) return null;
      return {
        ...item,
        nombre: prod.nombre,
        precio: obtenerPrecioFinal(prod),
        cantidad: Math.min(item.cantidad, prod.stock)
      };
    })
    .filter(Boolean);
}

function obtenerPrecioFinal(prod) {
  return (prod.precioOferta && prod.precioOferta > 0 && prod.precioOferta < prod.precio)
    ? prod.precioOferta
    : prod.precio;
}

function calcularDescuentoPorcentaje(prod) {
  if (!prod.precioOferta || prod.precioOferta >= prod.precio) return 0;
  return Math.round(((prod.precio - prod.precioOferta) / prod.precio) * 100);
}

function mostrarVista(vista) {
  document.getElementById("vista-tienda").classList.add("hidden");
  document.getElementById("vista-mis-pedidos").classList.add("hidden");
  document.getElementById("vista-admin").classList.add("hidden");

  document.querySelectorAll(".btn-nav").forEach(btn => btn.classList.remove("active"));

  if (vista === "tienda") {
    document.getElementById("vista-tienda").classList.remove("hidden");
    document.getElementById("nav-tienda").classList.add("active");
    renderizarOfertas();
    renderizarProductos();
  } else if (vista === "mis-pedidos") {
    document.getElementById("vista-mis-pedidos").classList.remove("hidden");
    document.getElementById("nav-mis-pedidos").classList.add("active");
    renderizarMisPedidos();
  } else if (vista === "admin") {
    if (!usuarioActual || usuarioActual.rol !== "admin") {
      alert("Acceso exclusivo para el administrador.");
      return mostrarVista("tienda");
    }
    document.getElementById("vista-admin").classList.remove("hidden");
    document.getElementById("nav-admin").classList.add("active");
    renderizarPanelAdmin();
  }
}

function filtrarCategoria(cat, boton) {
  categoriaActual = cat;
  document.querySelectorAll(".cat-btn").forEach(b => b.classList.remove("active"));
  if (boton) boton.classList.add("active");
  renderizarProductos();
  if (cat === "ofertas") {
    document.getElementById("seccion-catalogo").scrollIntoView({ behavior: "smooth" });
  }
}

function nombreCategoria(cat) {
  const nombres = {
    dormitorio: "Dormitorio",
    bano: "Baño",
    manijas: "Manija Interior",
    cerrojos: "Cerrojo"
  };
  return nombres[cat] || cat;
}

function crearTarjetaHTML(prod) {
  const precioFinal = obtenerPrecioFinal(prod);
  const descuento = calcularDescuentoPorcentaje(prod);
  const esOferta = descuento > 0;

  return `
    <div class="producto-card ${esOferta ? "es-oferta" : ""}">
      <div class="prod-visual">
        <span class="badge-cat">${nombreCategoria(prod.categoria)}</span>
        ${esOferta ? `<span class="badge-oferta">-${descuento}% OFERTA</span>` : ""}
        <span>${prod.icono || "🔐"}</span>
      </div>
      <div class="prod-body">
        <h3>${prod.nombre}</h3>
        <p class="prod-acabado">Acabado: ${prod.acabado}</p>
        <div class="prod-footer">
          <div>
            ${esOferta ? `<span class="precio-tachado">S/ ${prod.precio.toFixed(2)}</span>` : ""}
            <span class="prod-precio">S/ ${precioFinal.toFixed(2)}</span>
            <span class="prod-stock ${prod.stock <= 0 ? "agotado" : ""}">
              ${prod.stock > 0 ? `Stock: ${prod.stock} unid.` : "Agotado"}
            </span>
          </div>
          <button class="btn-primary" ${prod.stock <= 0 ? "disabled" : ""} onclick="abrirModalCantidad(${prod.id})">
            + Agregar
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderizarOfertas() {
  const seccion = document.getElementById("seccion-ofertas");
  const grid = document.getElementById("ofertas-grid");
  const enOferta = productos.filter(p => calcularDescuentoPorcentaje(p) > 0);

  if (enOferta.length === 0) {
    seccion.classList.add("hidden");
    return;
  }

  seccion.classList.remove("hidden");
  grid.innerHTML = enOferta.map(crearTarjetaHTML).join("");
}

function renderizarProductos() {
  const grid = document.getElementById("productos-grid");
  const textoBusqueda = document.getElementById("buscador").value.toLowerCase();

  const filtrados = productos.filter(p => {
    const esOferta = calcularDescuentoPorcentaje(p) > 0;
    const coincideCat =
      categoriaActual === "todos" ||
      (categoriaActual === "ofertas" && esOferta) ||
      p.categoria === categoriaActual;
    const coincideTexto =
      (p.nombre || "").toLowerCase().includes(textoBusqueda) ||
      (p.acabado || "").toLowerCase().includes(textoBusqueda);
    return coincideCat && coincideTexto;
  });

  if (filtrados.length === 0) {
    grid.innerHTML = `<p class="subtitle">No se encontraron productos con ese filtro.</p>`;
    return;
  }

  grid.innerHTML = filtrados.map(crearTarjetaHTML).join("");
}

/* MODAL PARA ELEGIR CUÁNTAS UNIDADES LLEVAR */
function abrirModalCantidad(idProducto) {
  const prod = productos.find(p => String(p.id) === String(idProducto));
  if (!prod || prod.stock <= 0) return;

  productoSeleccionadoId = prod.id;
  const precioFinal = obtenerPrecioFinal(prod);
  const yaEnCarrito = carrito.find(i => String(i.id) === String(prod.id));
  const cantidadActual = yaEnCarrito ? yaEnCarrito.cantidad : 0;
  const maxDisponible = Math.max(1, prod.stock - cantidadActual);

  document.getElementById("cant-icono").textContent = prod.icono || "🔐";
  document.getElementById("cant-nombre").textContent = prod.nombre;
  document.getElementById("cant-acabado").textContent = `Acabado: ${prod.acabado}`;
  document.getElementById("cant-precio-unit").textContent = `S/ ${precioFinal.toFixed(2)} c/u`;
  document.getElementById("cant-stock-info").textContent = `Disponible: ${maxDisponible} unid.`;

  const input = document.getElementById("cant-input");
  input.max = maxDisponible;
  input.value = 1;

  actualizarSubtotalModal();
  document.getElementById("modal-cantidad").classList.remove("hidden");
}

function cerrarModalCantidad() {
  productoSeleccionadoId = null;
  document.getElementById("modal-cantidad").classList.add("hidden");
}

function ajustarCantidadModal(delta) {
  const input = document.getElementById("cant-input");
  const max = parseInt(input.max, 10) || 1;
  let val = (parseInt(input.value, 10) || 1) + delta;
  if (val < 1) val = 1;
  if (val > max) val = max;
  input.value = val;
  actualizarSubtotalModal();
}

function fijarCantidadModal(cantidad) {
  const input = document.getElementById("cant-input");
  const max = parseInt(input.max, 10) || 1;
  input.value = Math.min(Math.max(1, cantidad), max);
  actualizarSubtotalModal();
}

function validarCantidadModal() {
  const input = document.getElementById("cant-input");
  const max = parseInt(input.max, 10) || 1;
  let val = parseInt(input.value, 10);
  if (isNaN(val) || val < 1) val = 1;
  if (val > max) val = max;
  input.value = val;
  actualizarSubtotalModal();
}

function actualizarSubtotalModal() {
  const prod = productos.find(p => String(p.id) === String(productoSeleccionadoId));
  if (!prod) return;
  const cantidad = parseInt(document.getElementById("cant-input").value, 10) || 1;
  const subtotal = obtenerPrecioFinal(prod) * cantidad;
  document.getElementById("cant-subtotal").textContent = `S/ ${subtotal.toFixed(2)}`;
}

function confirmarAgregarCantidad() {
  const prod = productos.find(p => String(p.id) === String(productoSeleccionadoId));
  if (!prod) return;

  const cantidadSolicitada = parseInt(document.getElementById("cant-input").value, 10) || 1;
  const precioFinal = obtenerPrecioFinal(prod);
  const existente = carrito.find(i => String(i.id) === String(prod.id));
  const totalFuturo = (existente ? existente.cantidad : 0) + cantidadSolicitada;

  if (totalFuturo > prod.stock) {
    alert(`Solo hay ${prod.stock} unidades disponibles en stock.`);
    return;
  }

  if (existente) {
    existente.cantidad += cantidadSolicitada;
    existente.precio = precioFinal;
  } else {
    carrito.push({
      id: prod.id,
      nombre: prod.nombre,
      precio: precioFinal,
      cantidad: cantidadSolicitada
    });
  }

  guardarEstadoLocal();
  actualizarCarritoUI();
  cerrarModalCantidad();
  toggleCarrito();
}

/* CARRITO LATERAL */
function toggleCarrito() {
  document.getElementById("carrito-drawer").classList.toggle("open");
  document.getElementById("carrito-overlay").classList.toggle("hidden");
}

function cambiarCantidadCarrito(idProducto, delta) {
  const item = carrito.find(i => String(i.id) === String(idProducto));
  const producto = productos.find(p => String(p.id) === String(idProducto));
  if (!item) return;

  item.cantidad += delta;
  if (item.cantidad <= 0) {
    carrito = carrito.filter(i => String(i.id) !== String(idProducto));
  } else if (producto && item.cantidad > producto.stock) {
    item.cantidad = producto.stock;
    alert("Stock máximo alcanzado.");
  }

  guardarEstadoLocal();
  actualizarCarritoUI();
}

function actualizarCarritoUI() {
  sincronizarCarritoConCatalogo();

  const contenedor = document.getElementById("carrito-items");
  const countSpan = document.getElementById("cart-count");
  const totalSpan = document.getElementById("carrito-total");

  const totalItems = carrito.reduce((acc, item) => acc + item.cantidad, 0);
  const totalPrecio = carrito.reduce((acc, item) => acc + (item.precio * item.cantidad), 0);

  countSpan.textContent = totalItems;
  totalSpan.textContent = `S/ ${totalPrecio.toFixed(2)}`;

  if (carrito.length === 0) {
    contenedor.innerHTML = `<p class="subtitle" style="text-align:center; margin-top:30px;">Tu carrito está vacío.</p>`;
    return;
  }

  contenedor.innerHTML = carrito.map(item => `
    <div class="cart-item">
      <div>
        <strong>${item.nombre}</strong>
        <div class="muted-small">S/ ${item.precio.toFixed(2)} c/u</div>
      </div>
      <div class="qty-controls">
        <button onclick="cambiarCantidadCarrito(${item.id}, -1)">-</button>
        <span>${item.cantidad}</span>
        <button onclick="cambiarCantidadCarrito(${item.id}, 1)">+</button>
      </div>
    </div>
  `).join("");
}

/* CHECKOUT: DIRECCIÓN Y MÉTODO DE PAGO */
function abrirModalCheckout() {
  sincronizarCarritoConCatalogo();
  actualizarCarritoUI();

  if (carrito.length === 0) {
    alert("Agrega productos al carrito primero.");
    return;
  }

  if (!usuarioActual) {
    alert("Por favor inicia sesión o crea tu cuenta para continuar con tu pedido.");
    toggleCarrito();
    abrirModalAuth();
    return;
  }

  const totalItems = carrito.reduce((acc, item) => acc + item.cantidad, 0);
  const totalPrecio = carrito.reduce((acc, item) => acc + (item.precio * item.cantidad), 0);

  document.getElementById("checkout-cant-items").textContent = totalItems;
  document.getElementById("checkout-total-final").textContent = `S/ ${totalPrecio.toFixed(2)}`;
  document.getElementById("checkout-direccion").value = usuarioActual.direccion || "";
  document.getElementById("checkout-telefono").value = usuarioActual.telefono || "";
  document.getElementById("checkout-referencia").value = "";

  actualizarCamposEntrega();
  mostrarInfoPago();

  toggleCarrito();
  document.getElementById("modal-checkout").classList.remove("hidden");
}

function cerrarModalCheckout() {
  document.getElementById("modal-checkout").classList.add("hidden");
}

function actualizarCamposEntrega() {
  const tipo = document.querySelector('input[name="tipo-entrega"]:checked').value;
  const bloqueDir = document.getElementById("bloque-direccion-envio");
  const inputDir = document.getElementById("checkout-direccion");

  if (tipo === "Envío a domicilio") {
    bloqueDir.classList.remove("hidden");
    inputDir.required = true;
  } else {
    bloqueDir.classList.add("hidden");
    inputDir.required = false;
  }
}

function mostrarInfoPago() {
  const metodo = document.querySelector('input[name="metodo-pago"]:checked').value;
  const box = document.getElementById("detalle-pago-box");

  const textos = {
    "Yape / Plin": "📱 <strong>Yape / Plin al número:</strong> 973 601 242 (Forja & Seguridad). Envía tu captura por WhatsApp al confirmar.",
    "Pago Contra Entrega": "💵 <strong>Pago Contra Entrega:</strong> Pagas en efectivo exacto o con Yape al momento de recibir tu pedido.",
    "Transferencia Bancaria": "🏦 <strong>Cuentas Bancarias:</strong> BCP / Interbank / BBVA — Se enviará el número de cuenta por WhatsApp al registrar el pedido.",
    "Tarjeta de Débito / Crédito": "💳 <strong>Pago con Tarjeta:</strong> Llevamos POS inalámbrico a tu domicilio o te enviamos enlace de pago seguro."
  };

  box.innerHTML = textos[metodo] || "";
}

async function confirmarPedidoFinal(e) {
  e.preventDefault();
  if (carrito.length === 0 || !usuarioActual) return;

  const tipoEntrega = document.querySelector('input[name="tipo-entrega"]:checked').value;
  const metodoPago = document.querySelector('input[name="metodo-pago"]:checked').value;
  const telefono = document.getElementById("checkout-telefono").value.trim();
  const direccionInput = document.getElementById("checkout-direccion").value.trim();
  const referencia = document.getElementById("checkout-referencia").value.trim();

  const direccionFinal = tipoEntrega === "Recojo en tienda"
    ? "Recojo en tienda"
    : (referencia ? `${direccionInput} (Ref: ${referencia})` : direccionInput);

  const total = carrito.reduce((acc, item) => acc + (item.precio * item.cantidad), 0);

  for (const item of carrito) {
    const prod = productos.find(p => String(p.id) === String(item.id));
    if (prod) {
      const nuevoStock = Math.max(0, prod.stock - item.cantidad);
      await updateDoc(doc(db, "productos", String(prod.id)), { stock: nuevoStock });
    }
  }

  usuarioActual.telefono = telefono;
  if (tipoEntrega === "Envío a domicilio" && direccionInput) {
    usuarioActual.direccion = direccionInput;
  }
  if (usuarioActual.rol === "cliente" && usuarioActual.email) {
    await setDoc(doc(db, "usuarios", usuarioActual.email), usuarioActual, { merge: true });
  }

  const pedidoId = "PED-" + Math.floor(1000 + Math.random() * 9000);
  const nuevoPedido = {
    id: pedidoId,
    timestamp: Date.now(),
    fecha: new Date().toLocaleString("es-PE"),
    clienteNombre: usuarioActual.nombre,
    clienteEmail: usuarioActual.email,
    clienteTelefono: telefono,
    tipoEntrega: tipoEntrega,
    clienteDireccion: direccionFinal,
    metodoPago: metodoPago,
    items: [...carrito],
    total: total,
    estado: "pendiente"
  };

  await setDoc(doc(db, "pedidos", pedidoId), nuevoPedido);
  carrito = [];
  guardarEstadoLocal();
  actualizarCarritoUI();
  cerrarModalCheckout();

  alert(`¡Pedido ${nuevoPedido.id} confirmado!\nEntrega: ${tipoEntrega}\nPago: ${metodoPago}`);
  if (usuarioActual.rol === "cliente") {
    mostrarVista("mis-pedidos");
  } else {
    mostrarVista("admin");
  }
}

/* MODAL ADMINISTRADOR POR CONTRASEÑA */
function abrirModalAdmin() {
  if (usuarioActual && usuarioActual.rol === "admin") {
    mostrarVista("admin");
    return;
  }
  document.getElementById("admin-pass-input").value = "";
  document.getElementById("modal-admin-pass").classList.remove("hidden");
  setTimeout(() => document.getElementById("admin-pass-input").focus(), 50);
}

function cerrarModalAdmin() {
  document.getElementById("modal-admin-pass").classList.add("hidden");
}

function verificarClaveAdmin(e) {
  e.preventDefault();
  const claveIngresada = document.getElementById("admin-pass-input").value;

  if (claveIngresada !== CLAVE_ADMIN) {
    alert("Contraseña de administrador incorrecta.");
    return;
  }

  usuarioActual = { ...ADMIN_SESSION_DATA };
  guardarEstadoLocal();
  cerrarModalAdmin();
  actualizarUIUsuario();
  mostrarVista("admin");
}

/* CUENTAS DE CLIENTE */
function abrirModalAuth() {
  document.getElementById("modal-auth").classList.remove("hidden");
}

function cerrarModalAuth() {
  document.getElementById("modal-auth").classList.add("hidden");
}

function cambiarModoAuth(modo) {
  modoAuth = modo;
  document.getElementById("tab-login").classList.toggle("active", modo === "login");
  document.getElementById("tab-registro").classList.toggle("active", modo === "registro");
  document.getElementById("campos-registro").classList.toggle("hidden", modo === "login");
  document.getElementById("auth-titulo").textContent = modo === "login" ? "Iniciar Sesión" : "Crear Cuenta de Cliente";
  document.getElementById("btn-auth-submit").textContent = modo === "login" ? "Ingresar" : "Registrarme";
}

async function manejarAuth(e) {
  e.preventDefault();
  const email = document.getElementById("auth-email").value.trim().toLowerCase();
  const pass = document.getElementById("auth-pass").value;

  if (modoAuth === "registro") {
    const nombre = document.getElementById("auth-nombre").value.trim();
    const telefono = document.getElementById("auth-telefono").value.trim();
    const direccion = document.getElementById("auth-direccion").value.trim();

    if (!nombre) return alert("Ingresa tu nombre completo.");
    if (usuarios.some(u => (u.email || "").toLowerCase() === email)) {
      return alert("Este correo ya está registrado.");
    }

    const nuevoUsuario = { nombre, email, pass, telefono, direccion, rol: "cliente" };
    await setDoc(doc(db, "usuarios", email), nuevoUsuario);
    usuarioActual = nuevoUsuario;
    guardarEstadoLocal();
    cerrarModalAuth();
    actualizarUIUsuario();
    document.getElementById("form-auth").reset();
    alert(`¡Bienvenido, ${nombre}! Tu cuenta ha sido creada.`);
  } else {
    const encontrado = usuarios.find(u => (u.email || "").toLowerCase() === email && u.pass === pass);
    if (!encontrado) {
      return alert("Correo o contraseña incorrectos.");
    }
    usuarioActual = encontrado;
    guardarEstadoLocal();
    cerrarModalAuth();
    actualizarUIUsuario();
    document.getElementById("form-auth").reset();
  }
}

function cerrarSesion() {
  usuarioActual = null;
  guardarEstadoLocal();
  actualizarUIUsuario();
  mostrarVista("tienda");
}

function actualizarUIUsuario() {
  const userArea = document.getElementById("user-area");
  const navMisPedidos = document.getElementById("nav-mis-pedidos");
  const navAdmin = document.getElementById("nav-admin");
  const btnAbrirAdmin = document.getElementById("btn-abrir-admin");

  if (!usuarioActual) {
    userArea.innerHTML = `<button class="btn-ghost" onclick="abrirModalAuth()">Ingresar / Cuenta</button>`;
    navMisPedidos.classList.add("hidden");
    navAdmin.classList.add("hidden");
    if (btnAbrirAdmin) btnAbrirAdmin.textContent = "🔑 Administrador";
  } else {
    userArea.innerHTML = `
      <span style="font-size:0.88rem;">Hola, <strong>${usuarioActual.nombre.split(" ")[0]}</strong></span>
      <button class="btn-ghost" onclick="cerrarSesion()">Salir</button>
    `;
    if (usuarioActual.rol === "admin") {
      navAdmin.classList.remove("hidden");
      navMisPedidos.classList.add("hidden");
      if (btnAbrirAdmin) btnAbrirAdmin.textContent = "🔓 Admin Activo";
    } else {
      navMisPedidos.classList.remove("hidden");
      navAdmin.classList.add("hidden");
      if (btnAbrirAdmin) btnAbrirAdmin.textContent = "🔑 Administrador";
    }
  }
}

function renderizarMisPedidos() {
  const contenedor = document.getElementById("lista-mis-pedidos");
  if (!usuarioActual) return;

  const misPedidos = pedidos.filter(p => p.clienteEmail === usuarioActual.email);
  if (misPedidos.length === 0) {
    contenedor.innerHTML = `<p class="subtitle">Aún no has realizado ningún pedido.</p>`;
    return;
  }

  contenedor.innerHTML = misPedidos.map(p => `
    <div class="pedido-card">
      <div class="pedido-top">
        <div>
          <strong>Pedido ${p.id}</strong> • <span class="muted-small">${p.fecha}</span>
        </div>
        <span class="estado-badge ${p.estado === 'hecho' ? 'estado-hecho' : 'estado-pendiente'}">
          ${p.estado === 'hecho' ? '✓ Entregado / Hecho' : '⏳ Pendiente'}
        </span>
      </div>
      <div class="pedido-meta-badges">
        <span class="meta-pill">📍 ${p.clienteDireccion}</span>
        <span class="meta-pill">💳 ${p.metodoPago || "Por coordinar"}</span>
        <span class="meta-pill">📞 ${p.clienteTelefono}</span>
      </div>
      <ul style="margin-left:18px; margin-bottom:10px;">
        ${p.items.map(i => `<li>${i.cantidad}x ${i.nombre} — S/ ${(Number(i.precio || 0) * Number(i.cantidad || 1)).toFixed(2)}</li>`).join("")}
      </ul>
      <div style="text-align:right;">
        <strong style="color:#fbbf24;">Total: S/ ${p.total.toFixed(2)}</strong>
      </div>
    </div>
  `).join("");
}

function cambiarTabAdmin(tab, boton) {
  tabAdminActual = tab;
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  boton.classList.add("active");
  renderizarPanelAdmin();
}

function renderizarPanelAdmin() {
  const hechos = pedidos.filter(p => p.estado === "hecho");
  const pendientes = pedidos.filter(p => p.estado === "pendiente");

  const totalVentas = hechos.reduce((acc, p) => acc + p.total, 0);
  const totalPendiente = pendientes.reduce((acc, p) => acc + p.total, 0);

  document.getElementById("stat-ventas-total").textContent = `S/ ${totalVentas.toFixed(2)}`;
  document.getElementById("stat-pendiente-monto").textContent = `S/ ${totalPendiente.toFixed(2)}`;
  document.getElementById("stat-pedidos-hechos").textContent = hechos.length;
  document.getElementById("stat-pedidos-pendientes").textContent = pendientes.length;

  const contenedor = document.getElementById("admin-contenido");

  if (tabAdminActual === "pendientes" || tabAdminActual === "hechos") {
    const lista = tabAdminActual === "pendientes" ? pendientes : hechos;
    if (lista.length === 0) {
      contenedor.innerHTML = `<div class="pedido-card"><p class="subtitle">No hay pedidos en esta sección.</p></div>`;
      return;
    }

    contenedor.innerHTML = lista.map(p => `
      <div class="pedido-card">
        <div class="pedido-top">
          <div>
            <strong>${p.id}</strong> | Cliente: <strong>${p.clienteNombre}</strong> (📞 ${p.clienteTelefono})
            <div class="muted-small">Fecha: ${p.fecha}</div>
          </div>
          <span class="estado-badge ${p.estado === 'hecho' ? 'estado-hecho' : 'estado-pendiente'}">
            ${p.estado === 'hecho' ? 'Venta Realizada' : 'Pendiente'}
          </span>
        </div>
        <div class="pedido-meta-badges">
          <span class="meta-pill">🚚 ${p.tipoEntrega || "Envío"}: <strong>${p.clienteDireccion}</strong></span>
          <span class="meta-pill">💳 Pago: <strong>${p.metodoPago || "No especificado"}</strong></span>
        </div>
        <ul style="margin-left:18px; margin-bottom:12px;">
          ${p.items.map(i => `<li>${i.cantidad}x ${i.nombre} (S/ ${(Number(i.precio || 0) * Number(i.cantidad || 1)).toFixed(2)})</li>`).join("")}
        </ul>
        <div class="pedido-footer">
          <strong style="color:#fbbf24;">Total: S/ ${p.total.toFixed(2)}</strong>
          ${p.estado === "pendiente"
            ? `<button class="btn-primary" onclick="cambiarEstadoPedido('${p.id}', 'hecho')">✓ Marcar como Ya Hecho (Venta)</button>`
            : `<button class="btn-ghost" onclick="cambiarEstadoPedido('${p.id}', 'pendiente')">↩ Regresar a Pendiente</button>`
          }
        </div>
      </div>
    `).join("");
  } else if (tabAdminActual === "inventario") {
    contenedor.innerHTML = `
      <div class="tabla-responsive">
        <table class="tabla-inventario">
          <thead>
            <tr>
              <th>Producto</th>
              <th>Categoría</th>
              <th>Precio</th>
              <th>Stock</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${productos.map(p => {
              const desc = calcularDescuentoPorcentaje(p);
              return `
                <tr>
                  <td>
                    <strong>${p.nombre}</strong>
                    ${desc > 0 ? `<span class="estado-badge estado-pendiente" style="margin-left:6px;">-${desc}%</span>` : ""}
                    <br><small class="muted-small">${p.acabado}</small>
                  </td>
                  <td>${nombreCategoria(p.categoria)}</td>
                  <td>
                    ${desc > 0
                      ? `<small style="text-decoration:line-through; color:#94a3b8;">S/ ${p.precio.toFixed(2)}</small><br><strong style="color:#fbbf24;">S/ ${p.precioOferta.toFixed(2)}</strong>`
                      : `<strong>S/ ${p.precio.toFixed(2)}</strong>`
                    }
                  </td>
                  <td>${p.stock} unid.</td>
                  <td style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button class="btn-small" onclick="sumarStock(${p.id}, 5)">+5 Stock</button>
                    <button class="btn-ghost" style="min-height:34px; padding:4px 10px; font-size:0.8rem;" onclick="configurarOfertaProducto(${p.id})">
                      ${desc > 0 ? "Editar Oferta" : "Poner Oferta"}
                    </button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }
}

async function cambiarEstadoPedido(idPedido, nuevoEstado) {
  await updateDoc(doc(db, "pedidos", idPedido), { estado: nuevoEstado });
}

async function sumarStock(idProducto, cantidad) {
  const prod = productos.find(p => String(p.id) === String(idProducto));
  if (!prod) return;
  await updateDoc(doc(db, "productos", String(prod.id)), { stock: prod.stock + cantidad });
}

async function configurarOfertaProducto(idProducto) {
  const prod = productos.find(p => String(p.id) === String(idProducto));
  if (!prod) return;

  const actual = prod.precioOferta ? prod.precioOferta.toFixed(2) : "";
  const entrada = prompt(
    `Precio normal de "${prod.nombre}": S/ ${prod.precio.toFixed(2)}\nIngresa el precio de oferta en S/ (o deja vacío / 0 para quitar oferta):`,
    actual
  );

  if (entrada === null) return;
  const valor = parseFloat(entrada);
  const precioOferta = (!isNaN(valor) && valor > 0 && valor < prod.precio) ? valor : null;

  await updateDoc(doc(db, "productos", String(prod.id)), { precioOferta });
}

function abrirModalNuevoProducto() {
  document.getElementById("modal-producto").classList.remove("hidden");
}

function cerrarModalNuevoProducto() {
  document.getElementById("modal-producto").classList.add("hidden");
}

async function guardarNuevoProducto(e) {
  e.preventDefault();
  const nombre = document.getElementById("prod-nombre").value.trim();
  const categoria = document.getElementById("prod-categoria").value;
  const acabado = document.getElementById("prod-acabado").value.trim();
  const precio = parseFloat(document.getElementById("prod-precio").value);
  const ofertaRaw = parseFloat(document.getElementById("prod-oferta").value);
  const stock = parseInt(document.getElementById("prod-stock").value, 10);

  const precioOferta = (!isNaN(ofertaRaw) && ofertaRaw > 0 && ofertaRaw < precio) ? ofertaRaw : null;
  const nuevoId = Date.now();

  const nuevoProd = {
    id: nuevoId,
    nombre,
    categoria,
    acabado,
    precio,
    precioOferta,
    stock,
    icono: "🔐"
  };

  await setDoc(doc(db, "productos", String(nuevoId)), nuevoProd);
  cerrarModalNuevoProducto();
  e.target.reset();
  alert("Producto agregado al catálogo.");
}

// Exponer funciones para los manejadores inline en index.html
Object.assign(window, {
  mostrarVista,
  filtrarCategoria,
  renderizarProductos,
  abrirModalCantidad,
  cerrarModalCantidad,
  ajustarCantidadModal,
  fijarCantidadModal,
  validarCantidadModal,
  confirmarAgregarCantidad,
  toggleCarrito,
  cambiarCantidadCarrito,
  abrirModalCheckout,
  cerrarModalCheckout,
  actualizarCamposEntrega,
  mostrarInfoPago,
  confirmarPedidoFinal,
  abrirModalAdmin,
  cerrarModalAdmin,
  verificarClaveAdmin,
  abrirModalAuth,
  cerrarModalAuth,
  cambiarModoAuth,
  manejarAuth,
  cerrarSesion,
  cambiarTabAdmin,
  cambiarEstadoPedido,
  sumarStock,
  configurarOfertaProducto,
  abrirModalNuevoProducto,
  cerrarModalNuevoProducto,
  guardarNuevoProducto
});
