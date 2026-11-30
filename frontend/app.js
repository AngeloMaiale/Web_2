'use strict';

const API = '/api';
const TOKEN_KEY = 'nomina.accessToken';
const $ = (id) => document.getElementById(id);

let accessToken = sessionStorage.getItem(TOKEN_KEY);
let toastTimer;
let currentSession = null;
let currentAllowedOptions = [];

const MENU_OPTIONS = {
  DASHBOARD: { label: 'Inicio', hash: '#/dashboard', view: 'dashboard-view', icon: 'home' },
  ORGANIZACION: { label: 'Empresa', hash: '#/empresas', view: 'companies-view', icon: 'building' },
  EMPLEADOS: { label: 'Empleados', hash: '#/empleados', view: 'employees-view', icon: 'users' },
  CONCEPTOS: { label: 'Conceptos', hash: '#/conceptos', icon: 'document' },
  TIEMPO: { label: 'Asistencia', hash: '#/tiempo', icon: 'clock' },
  PRESTAMOS: { label: 'Préstamos', hash: '#/prestamos', icon: 'wallet' },
  NOMINA: { label: 'Nómina', hash: '#/nomina', icon: 'calculator' },
  RECIBOS: { label: 'Recibos', hash: '#/recibos', icon: 'receipt' },
  USUARIOS: { label: 'Usuarios', hash: '#/usuarios', icon: 'user' },
  PERMISOS: { label: 'Permisos', hash: '#/permisos', icon: 'shield' },
  AUDITORIA: { label: 'Auditoría', hash: '#/auditoria', icon: 'history' },
};

const MENU_ICONS = {
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h2m2 0h2M9 11h2m2 0h2M9 15h2m2 0h2M10 21v-3h4v3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  document: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8m-8 4h8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-5 5h2M7 5V3h11"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2m4 0h2m-8 4h2m4 0h2"/>',
  receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2z"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11"/><path d="m9 12 2 2 4-4"/>',
  history: '<path d="M3 12a9 9 0 1 0 2.64-6.36L3 8"/><path d="M3 3v5h5m4-1v5l3 2"/>',
};

function saveToken(token) {
  accessToken = token || null;
  if (accessToken) {
    sessionStorage.setItem(TOKEN_KEY, accessToken);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

function showToast(message, type = 'error') {
  const toast = $('app-toast');
  toast.textContent = message;
  toast.className = `toast toast-${type} visible`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove('visible');
  }, 4500);
}

function showLogin(error = '') {
  currentSession = null;
  currentAllowedOptions = [];
  $('app-view').classList.remove('active');
  $('login-view').classList.add('active');
  $('login-error').textContent = error;
  $('password').value = '';
}

function validate(username, password) {
  if (!username || !password) return 'Usuario y contraseña son obligatorios';
  if (username.length > 100 || password.length > 200) return 'Usuario o contraseña demasiado largos';
  return null;
}

async function api(path, method = 'GET', body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const response = await fetch(API + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('El servidor devolvió una respuesta inválida');
  }

  if (!response.ok || data.ok === false) {
    const message = data.message || data.error || `Error HTTP ${response.status}`;
    if (response.status === 401 && accessToken) {
      saveToken(null);
      showLogin();
      showToast('Tu sesión expiró. Inicia sesión nuevamente.');
    } else if (response.status === 403) {
      showToast('No tienes permisos para esta acción.');
    }
    throw new Error(message);
  }

  return data;
}

function iconMarkup(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${MENU_ICONS[name] || MENU_ICONS.document}</svg>`;
}

function optionForHash(hash) {
  return currentAllowedOptions.find((option) => {
    const config = MENU_OPTIONS[option.option];
    return config?.view && config.hash === hash;
  });
}

function defaultHash() {
  const defaultOption = currentAllowedOptions.find((option) => option.option === 'DASHBOARD' && MENU_OPTIONS[option.option]?.view);
  if (defaultOption) return MENU_OPTIONS[defaultOption.option].hash;
  const firstOption = currentAllowedOptions.find((option) => MENU_OPTIONS[option.option]?.view);
  return firstOption ? MENU_OPTIONS[firstOption.option].hash : '';
}

function renderSidebar() {
  const nav = $('sidebar-nav');
  nav.replaceChildren();

  currentAllowedOptions.forEach((option) => {
    const config = MENU_OPTIONS[option.option];
    if (!config?.view) return;

    const link = document.createElement('a');
    link.className = 'nav-link';
    link.href = config.hash;
    link.dataset.option = option.option;
    link.innerHTML = `${iconMarkup(config.icon)}<span>${config.label}</span>`;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      navigate(config.hash);
    });
    nav.append(link);
  });
}

function renderProfiles() {
  const profiles = Array.isArray(currentSession.profiles) ? currentSession.profiles : [];
  const activeProfile = currentSession.activeProfile || profiles[0] || null;
  const select = $('profile-select');

  select.replaceChildren();
  profiles.forEach((profile) => {
    const option = document.createElement('option');
    option.value = profile.profileId ? `id:${profile.profileId}` : `role:${profile.role}`;
    option.textContent = profile.roleName || profile.role;
    select.append(option);
  });

  $('profile-control').hidden = profiles.length < 2;
  $('active-role').textContent = activeProfile
    ? (activeProfile.roleName || activeProfile.role)
    : 'Sin perfil activo';
  $('dashboard-role').textContent = activeProfile
    ? (activeProfile.roleName || activeProfile.role)
    : 'Sin perfil activo';

  if (activeProfile) {
    select.value = activeProfile.profileId
      ? `id:${activeProfile.profileId}`
      : `role:${activeProfile.role}`;
  }

  $('profiles-container').replaceChildren(...profiles.map((profile) => {
    const card = document.createElement('article');
    card.className = 'profile-card';
    const name = document.createElement('h3');
    name.textContent = profile.displayName || profile.roleName || profile.role;
    const badge = document.createElement('span');
    badge.className = 'badge badge-role';
    badge.textContent = profile.role;
    card.append(name, badge);
    return card;
  }));
}

function showApp(session, allowedOptions = []) {
  currentSession = session;
  currentAllowedOptions = Array.isArray(allowedOptions) ? allowedOptions : [];
  $('login-view').classList.remove('active');
  $('app-view').classList.add('active');
  $('user-display').textContent = session.username;
  $('welcome-name').textContent = session.username;
  $('userid-display').textContent = session.userId;
  $('expires-display').textContent = session.expiresAt
    ? new Date(session.expiresAt).toLocaleString()
    : 'No disponible';

  renderSidebar();
  renderProfiles();

  const activeHash = optionForHash(window.location.hash) ? window.location.hash : defaultHash();
  if (activeHash && window.location.hash !== activeHash) {
    navigate(activeHash);
  } else {
    routeFromHash();
  }
}

function routeFromHash() {
  if (!currentSession) return;

  const requestedHash = window.location.hash || defaultHash();
  const option = optionForHash(requestedHash);
  if (!option) {
    const fallback = defaultHash();
    if (fallback && requestedHash !== fallback) {
      navigate(fallback);
      return;
    }
    $('dashboard-view').hidden = true;
    $('companies-view').hidden = true;
    $('employees-view').hidden = true;
    $('empty-view').hidden = false;
    $('page-title').textContent = 'Módulo no disponible';
    return;
  }

  const config = MENU_OPTIONS[option.option];
  $('page-title').textContent = config.label;
  $('dashboard-view').hidden = config.view !== 'dashboard-view';
  $('companies-view').hidden = config.view !== 'companies-view';
  $('employees-view').hidden = config.view !== 'employees-view';
  $('empty-view').hidden = true;

  $('sidebar-nav').querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.option === option.option);
  });

  if (config.view === 'companies-view') loadCompanies();
  if (config.view === 'employees-view') loadEmployees();
}

function navigate(hash) {
  if (window.location.hash === hash) {
    routeFromHash();
  } else {
    window.location.hash = hash;
  }
}

async function toProcess(tx, params = {}) {
  const result = await api('/toProcess', 'POST', { tx, params });
  return result.data;
}

function renderCompanies(companies) {
  const tbody = $('companies-table-body');
  tbody.replaceChildren();

  if (!companies.length) {
    $('companies-feedback').textContent = 'No hay empresas registradas.';
    return;
  }

  $('companies-feedback').textContent = `${companies.length} empresa${companies.length === 1 ? '' : 's'} registrada${companies.length === 1 ? '' : 's'}.`;
  companies.forEach((company) => {
    const row = document.createElement('tr');
    const nameCell = document.createElement('td');
    nameCell.textContent = company.legalName;
    const rifCell = document.createElement('td');
    rifCell.textContent = company.rif;
    row.append(nameCell, rifCell);
    tbody.append(row);
  });
}

async function loadCompanies() {
  $('companies-feedback').textContent = 'Cargando empresas…';
  try {
    const companies = await toProcess(1, {});
    if (!Array.isArray(companies)) {
      throw new Error('El servidor devolvió un listado de empresas inválido');
    }
    renderCompanies(companies);
  } catch (error) {
    $('companies-feedback').textContent = error.message;
  }
}

function openCompanyModal() {
  $('company-form').reset();
  $('modal-error').textContent = '';
  $('company-modal').showModal();
  $('company-name').focus();
}

function statusBadgeClass(status) {
  const classes = {
    ACTIVE: 'badge-active',
    SUSPENDED: 'badge-warning',
    ON_LEAVE: 'badge-warning',
    TERMINATED: 'badge-terminated',
  };
  return classes[status] || 'badge-role';
}

function renderEmployees(employees) {
  const tbody = $('employees-table-body');
  tbody.replaceChildren();

  if (!employees.length) {
    $('employees-feedback').textContent = 'No hay empleados registrados.';
    return;
  }

  $('employees-feedback').textContent = `${employees.length} empleado${employees.length === 1 ? '' : 's'} registrado${employees.length === 1 ? '' : 's'}.`;
  employees.forEach((employee) => {
    const row = document.createElement('tr');
    const nameCell = document.createElement('td');
    nameCell.textContent = [employee.firstName, employee.lastName].filter(Boolean).join(' ');
    const nationalIdCell = document.createElement('td');
    nationalIdCell.textContent = employee.nationalId || '—';
    const salaryTypeCell = document.createElement('td');
    salaryTypeCell.textContent = { FIXED: 'Fijo', HOURLY: 'Por hora' }[employee.salaryType] || 'Sin términos';
    const frequencyCell = document.createElement('td');
    frequencyCell.textContent = { WEEKLY: 'Semanal', BIWEEKLY: 'Quincenal', MONTHLY: 'Mensual' }[employee.payFrequency] || 'Sin términos';
    const statusCell = document.createElement('td');
    const status = document.createElement('span');
    status.className = `badge ${statusBadgeClass(employee.status)}`;
    status.textContent = { ACTIVE: 'Activo', SUSPENDED: 'Suspendido', ON_LEAVE: 'De permiso', TERMINATED: 'Terminado' }[employee.status] || employee.status || 'Sin estado';
    statusCell.append(status);
    row.append(nameCell, nationalIdCell, salaryTypeCell, frequencyCell, statusCell);
    tbody.append(row);
  });
}

async function loadEmployees() {
  $('employees-feedback').textContent = 'Cargando empleados…';
  try {
    const employees = await toProcess(10, {});
    if (!Array.isArray(employees)) {
      throw new Error('El servidor devolvió un listado de empleados inválido');
    }
    renderEmployees(employees);
  } catch (error) {
    $('employees-feedback').textContent = error.message;
  }
}

function employeeFieldError(input) {
  if (input.id === 'employee-effective-from') {
    const hireDate = $('employee-hire-date').value;
    if (hireDate && input.value && input.value < hireDate) {
      return 'La vigencia no puede ser anterior a la fecha de ingreso.';
    }
  }
  return input.validity.valid ? '' : (input.validationMessage || 'Revisa este campo.');
}

function updateEmployeeField(input) {
  const error = employeeFieldError(input);
  const errorElement = $(`${input.id}-error`);
  if (errorElement) errorElement.textContent = error;
  input.classList.toggle('input-invalid', Boolean(error));
  if (error) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
  return !error;
}

function validateEmployeeForm() {
  const fields = Array.from($('employee-form').querySelectorAll('input, select'));
  const valid = fields.map(updateEmployeeField).every(Boolean);
  return valid && $('employee-form').reportValidity();
}

async function openEmployeeModal() {
  const form = $('employee-form');
  form.reset();
  $('employee-modal-error').textContent = '';
  form.querySelectorAll('.field-error').forEach((fieldError) => {
    fieldError.textContent = '';
  });
  form.querySelectorAll('.input-invalid').forEach((input) => {
    input.classList.remove('input-invalid');
    input.removeAttribute('aria-invalid');
  });

  const today = new Date();
  const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  $('employee-hire-date').value = todayValue;
  $('employee-effective-from').value = todayValue;
  $('employee-effective-from').dataset.defaultDate = todayValue;
  $('employee-modal').showModal();
  $('save-employee-btn').disabled = true;

  const companySelect = $('employee-company');
  companySelect.replaceChildren(new Option('Cargando empresas…', ''));
  try {
    const companies = await toProcess(1, {});
    if (!Array.isArray(companies)) {
      throw new Error('El servidor devolvió un listado de empresas inválido');
    }
    companySelect.replaceChildren(new Option('Selecciona una empresa', ''));
    companies.forEach((company) => {
      companySelect.add(new Option(company.legalName, company.id));
    });
    if (!companies.length) {
      $('employee-modal-error').textContent = 'Registra una empresa antes de crear empleados.';
    }
  } catch (error) {
    companySelect.replaceChildren(new Option('No se pudieron cargar las empresas', ''));
    $('employee-modal-error').textContent = error.message;
  } finally {
    $('save-employee-btn').disabled = false;
    $('employee-first-name').focus();
  }
}

async function switchProfile() {
  const selected = $('profile-select').value;
  if (!selected) return;

  const [kind, value] = selected.split(':', 2);
  const payload = kind === 'id' ? { profileId: Number(value) } : { role: value };
  const select = $('profile-select');
  select.disabled = true;

  try {
    const response = await api('/auth/switch-profile', 'POST', payload);
    const result = response.data;
    if (!result?.token || !result.session) {
      throw new Error('El servidor no devolvió el nuevo perfil de sesión');
    }
    saveToken(result.token);
    showApp(result.session, result.allowedOptions);
  } catch (error) {
    const activeProfile = currentSession?.activeProfile;
    if (activeProfile) {
      select.value = activeProfile.profileId
        ? `id:${activeProfile.profileId}`
        : `role:${activeProfile.role}`;
    }
    if (accessToken) showToast(error.message);
  } finally {
    select.disabled = false;
  }
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = $('username').value.trim();
  const password = $('password').value;
  const validationError = validate(username, password);
  if (validationError) return showLogin(validationError);

  const submitButton = $('login-submit');
  submitButton.disabled = true;
  try {
    const response = await api('/auth/login', 'POST', { username, password });
    const result = response.data;
    if (!result?.token || !result.session) {
      throw new Error('La respuesta de inicio de sesión no contiene una sesión válida');
    }
    saveToken(result.token);
    showApp(result.session, result.allowedOptions);
  } catch (error) {
    showLogin(error.message);
  } finally {
    submitButton.disabled = false;
  }
});

$('logout-btn').addEventListener('click', async () => {
  try {
    await api('/auth/logout', 'POST');
    saveToken(null);
    showLogin();
    window.location.hash = '';
  } catch (error) {
    if (accessToken) showToast(error.message);
  }
});

$('new-company-btn').addEventListener('click', openCompanyModal);
$('close-modal-btn').addEventListener('click', () => $('company-modal').close());
$('cancel-modal-btn').addEventListener('click', () => $('company-modal').close());
$('new-employee-btn').addEventListener('click', openEmployeeModal);
$('close-employee-modal-btn').addEventListener('click', () => $('employee-modal').close());
$('cancel-employee-modal-btn').addEventListener('click', () => $('employee-modal').close());
$('profile-select').addEventListener('change', switchProfile);
window.addEventListener('hashchange', routeFromHash);

$('company-rif').addEventListener('input', (event) => {
  event.target.value = event.target.value.toUpperCase();
});

$('employee-national-id').addEventListener('input', (event) => {
  event.target.value = event.target.value.toUpperCase();
});
$('employee-rif').addEventListener('input', (event) => {
  event.target.value = event.target.value.toUpperCase();
});
$('employee-hire-date').addEventListener('input', () => {
  const effectiveFrom = $('employee-effective-from');
  if (!effectiveFrom.value || effectiveFrom.value === effectiveFrom.dataset.defaultDate) {
    effectiveFrom.value = $('employee-hire-date').value;
    effectiveFrom.dataset.defaultDate = effectiveFrom.value;
  }
  updateEmployeeField(effectiveFrom);
});
$('employee-form').querySelectorAll('input, select').forEach((input) => {
  input.addEventListener('input', () => {
    updateEmployeeField(input);
  });
  input.addEventListener('change', () => {
    updateEmployeeField(input);
  });
});

$('company-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = $('company-form');
  if (!form.reportValidity()) return;

  const params = {
    legalName: $('company-name').value.trim(),
    rif: $('company-rif').value.trim().toUpperCase(),
    ivssEmployerNo: $('company-ivss').value.trim() || null,
    address: $('company-address').value.trim() || null,
  };
  const submitButton = $('save-company-btn');
  submitButton.disabled = true;
  $('modal-error').textContent = '';

  try {
    await toProcess(2, params);
    $('company-modal').close();
    showToast('Empresa creada correctamente.', 'success');
    if (window.location.hash === '#/empresas') await loadCompanies();
  } catch (error) {
    $('modal-error').textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

$('employee-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!validateEmployeeForm()) return;

  const employeeParams = {
    companyId: Number($('employee-company').value),
    employeeCode: $('employee-code').value.trim(),
    nationalId: $('employee-national-id').value.trim().toUpperCase(),
    rif: $('employee-rif').value.trim().toUpperCase() || null,
    ivssNo: $('employee-ivss').value.trim() || null,
    firstName: $('employee-first-name').value.trim(),
    lastName: $('employee-last-name').value.trim(),
    birthDate: $('employee-birth-date').value || null,
    email: $('employee-email').value.trim() || null,
    phone: $('employee-phone').value.trim() || null,
    hireDate: $('employee-hire-date').value,
  };
  const termsParams = {
    salaryType: $('employee-salary-type').value,
    salaryAmount: Number($('employee-salary-amount').value),
    currency: $('employee-currency').value,
    payFrequency: $('employee-pay-frequency').value,
    shift: $('employee-shift').value,
    effectiveFrom: $('employee-effective-from').value,
  };
  const submitButton = $('save-employee-btn');
  submitButton.disabled = true;
  $('employee-modal-error').textContent = '';

  try {
    const employee = await toProcess(12, employeeParams);
    if (!employee || employee.id === undefined || employee.id === null) {
      $('employee-modal').close();
      await loadEmployees();
      showToast('El servidor no devolvió el identificador del empleado. Verifica el listado antes de reintentar.');
      return;
    }

    try {
      await toProcess(16, { employeeId: employee.id, ...termsParams });
    } catch (error) {
      $('employee-modal').close();
      await loadEmployees();
      showToast(`Empleado ${employee.id} creado, pero no se pudieron asignar sus términos: ${error.message}`);
      return;
    }

    $('employee-modal').close();
    showToast('Empleado creado correctamente.', 'success');
    if (window.location.hash === '#/empleados') await loadEmployees();
  } catch (error) {
    $('employee-modal-error').textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

$('company-modal').addEventListener('click', (event) => {
  if (event.target === $('company-modal')) $('company-modal').close();
});

$('employee-modal').addEventListener('click', (event) => {
  if (event.target === $('employee-modal')) $('employee-modal').close();
});

async function initialize() {
  if (!accessToken) {
    showLogin();
    return;
  }

  try {
    const response = await api('/auth/session');
    if (response.active && response.data?.session) {
      showApp(response.data.session, response.data.allowedOptions);
    } else {
      saveToken(null);
      showLogin();
    }
  } catch (error) {
    if (accessToken) {
      saveToken(null);
      showLogin();
      showToast(error.message);
    }
  }
}

initialize();
