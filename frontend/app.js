'use strict';

const API = '/api';
const TOKEN_KEY = 'nomina.accessToken';
const $ = (id) => document.getElementById(id);

let accessToken = sessionStorage.getItem(TOKEN_KEY);
let toastTimer;
let currentSession = null;
let allowedOptions = [];
let currentEmployees = [];
let currentCompanies = [];
let currentConcepts = [];
let currentLegalRules = [];
let currentLegalParameters = [];
let currentLoans = [];
let currentPayrollPeriods = [];
let selectedPayrollPeriod = null;
let editingCompanyId = null;
let editingConceptId = null;
let organizationItemType = null;
let currentAssignmentEmployeeId = null;
let editingLegalRuleId = null;
let editingLegalParameterId = null;
let currentUsers = [];
let currentPermissionsMatrix = null;
let currentAuditLogs = [];

const MENU_OPTIONS = {
  DASHBOARD: { label: 'Dashboard', hash: '#/dashboard', view: 'dashboard-view', template: 'dashboard-template', icon: 'home' },
  ORGANIZACION: { label: 'Empresas', hash: '#/empresas', view: 'companies-view', template: 'companies-template', icon: 'building' },
  EMPLEADOS: { label: 'Empleados', hash: '#/empleados', view: 'employees-view', template: 'employees-template', icon: 'users' },
  CONCEPTOS: { label: 'Conceptos', hash: '#/conceptos', view: 'concepts-view', template: 'concepts-template', icon: 'document' },
  TIEMPO: { label: 'Asistencia y horas extra', hash: '#/tiempo', view: 'time-view', template: 'time-template', icon: 'clock' },
  PRESTAMOS: { label: 'Préstamos', hash: '#/prestamos', view: 'loans-view', template: 'loans-template', icon: 'wallet' },
  NOMINA: { label: 'Nómina', hash: '#/nomina', view: 'payroll-view', template: 'payroll-template', icon: 'calculator' },
  RECIBOS: { label: 'Recibos', hash: '#/recibos', view: 'receipts-view', template: 'receipts-template', icon: 'receipt' },
  USUARIOS: { label: 'Usuarios', hash: '#/usuarios', view: 'users-view', template: 'users-template', icon: 'userShield' },
  PERMISOS: { label: 'Permisos', hash: '#/permisos', view: 'permissions-view', template: 'permissions-template', icon: 'lock' },
  AUDITORIA: { label: 'Auditoría', hash: '#/auditoria', view: 'audit-view', template: 'audit-template', icon: 'audit' },
};

const MENU_ICONS = {
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h2m2 0h2M9 11h2m2 0h2M9 15h2m2 0h2M10 21v-3h4v3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  document: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8m-8 4h8"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M16 14h2"/>',
  calculator: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h2m4 0h2m-8 4h2m4 0h2m-8 4h2m4 0h2"/>',
  receipt: '<path d="M5 3 7 4.5 9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5L15 21l-3-1.5L9 21l-2-1.5L5 21z"/><path d="M8 9h8m-8 4h8m-8 4h5"/>',
  userShield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><circle cx="12" cy="10" r="2.5"/><path d="M8.5 16.5a4 4 0 0 1 7 0"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1"/>',
  audit: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6m-6 4h4"/>',
};

const CONCEPT_CATEGORIES = {
  EARNING: ['BASE_SALARY', 'OVERTIME', 'BONUS', 'OTHER'],
  DEDUCTION: ['LEGAL_DEDUCTION', 'OPTIONAL_DEDUCTION', 'LOAN', 'TAX_WITHHOLDING', 'OTHER'],
  EMPLOYER_CONTRIBUTION: ['LEGAL_DEDUCTION', 'OTHER'],
};

const CONCEPT_CATEGORY_LABELS = {
  BASE_SALARY: 'Salario base',
  OVERTIME: 'Horas extra',
  BONUS: 'Bono',
  LEGAL_DEDUCTION: 'Deducción legal',
  OPTIONAL_DEDUCTION: 'Deducción opcional',
  LOAN: 'Préstamo',
  TAX_WITHHOLDING: 'Retención de impuestos',
  OTHER: 'Otro',
};

function saveToken(token) {
  accessToken = token || null;
  if (accessToken) sessionStorage.setItem(TOKEN_KEY, accessToken);
  else sessionStorage.removeItem(TOKEN_KEY);
}

function showToast(message, type = 'error') {
  const toast = $('app-toast');
  toast.textContent = message;
  toast.className = `toast toast-${type} visible`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 4500);
}

function hideBootLoader() {
  const loader = $('auth-boot-loader');
  if (loader) loader.hidden = true;
}

function showLogin(error = '') {
  hideBootLoader();
  $('app-view').classList.remove('active');
  $('app-view').hidden = true;
  $('login-view').hidden = false;
  $('login-view').classList.add('active');
  $('login-error').textContent = error;
  $('password').value = '';
  currentSession = null;
}

function canUseOrganization() {
  return allowedOptions.some((option) =>
    option.subsystem === 'nomina' && option.option === 'ORGANIZACION');
}

function renderSidebar() {
  const nav = $('sidebar-nav');
  nav.replaceChildren();

  for (const option of allowedOptions) {
    const config = MENU_OPTIONS[option.option];
    if (!config) continue;

    const link = document.createElement('a');
    link.className = 'nav-link';
    link.href = config.hash;
    link.dataset.option = option.option;
    link.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${MENU_ICONS[config.icon]}</svg><span>${config.label}</span>`;
    nav.append(link);
  }
}

function renderProfiles() {
  const profiles = Array.isArray(currentSession.profiles) ? currentSession.profiles : [];
  const activeProfile = currentSession.activeProfile || profiles[0] || null;
  const select = $('profile-select');

  select.replaceChildren();
  for (const profile of profiles) {
    const option = document.createElement('option');
    option.value = profile.profileId ? `id:${profile.profileId}` : `role:${profile.role}`;
    option.textContent = profile.roleName || profile.role;
    select.append(option);
  }

  $('profile-control').hidden = profiles.length < 2;
  $('active-role').textContent = activeProfile?.roleName || activeProfile?.role || '';
  if (activeProfile) {
    select.value = activeProfile.profileId
      ? `id:${activeProfile.profileId}`
      : `role:${activeProfile.role}`;
  }

  if (!$('profiles-container')) return;
  $('dashboard-role').textContent = activeProfile?.roleName || activeProfile?.role || 'Sin perfil activo';
  const container = $('profiles-container');
  container.replaceChildren(...profiles.map((profile) => {
    const card = document.createElement('article');
    card.className = 'profile-card';
    const name = document.createElement('h4');
    name.textContent = profile.displayName || profile.roleName || profile.role;
    const badge = document.createElement('span');
    badge.className = 'role-code';
    badge.textContent = profile.role;
    card.append(name, badge);
    return card;
  }));
}

function showApp(session, options = []) {
  hideBootLoader();
  currentSession = session;
  allowedOptions = Array.isArray(options) ? options : [];
  $('login-view').classList.remove('active');
  $('login-view').hidden = true;
  $('app-view').hidden = false;
  $('app-view').classList.add('active');
  $('user-display').textContent = session.username;

  renderSidebar();
  renderProfiles();
  routeFromHash();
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

async function toProcess(tx, params = {}) {
  const result = await api('/toProcess', 'POST', { tx, params });
  return result.data;
}

function defaultHash() {
  if (allowedOptions.some((option) => option.option === 'DASHBOARD')) return '#/dashboard';
  if (canUseOrganization()) return '#/empresas';
  if (allowedOptions.some((option) => option.option === 'EMPLEADOS')) return '#/empleados';
  if (allowedOptions.some((option) => option.option === 'CONCEPTOS')) return '#/conceptos';
  if (allowedOptions.some((option) => option.option === 'TIEMPO')) return '#/tiempo';
  if (allowedOptions.some((option) => option.option === 'PRESTAMOS')) return '#/prestamos';
  if (allowedOptions.some((option) => option.option === 'NOMINA')) return '#/nomina';
  if (allowedOptions.some((option) => option.option === 'RECIBOS')) return '#/recibos';
  if (allowedOptions.some((option) => option.option === 'USUARIOS')) return '#/usuarios';
  if (allowedOptions.some((option) => option.option === 'PERMISOS')) return '#/permisos';
  if (allowedOptions.some((option) => option.option === 'AUDITORIA')) return '#/auditoria';
  return '';
}

function routeFromHash() {
  if (!currentSession) return;
  if (!location.hash && defaultHash()) {
    location.hash = defaultHash();
    return;
  }
  const requestedHash = location.hash || defaultHash();
  const option = allowedOptions.find((item) =>
    MENU_OPTIONS[item.option]?.hash === requestedHash);

  if (!option) {
    const fallback = defaultHash();
    if (fallback && requestedHash !== fallback) {
      location.hash = fallback;
      return;
    }
    return;
  }

  const config = MENU_OPTIONS[option.option];
  $('page-title').textContent = config.label;
  $('view-container').replaceChildren($(config.template).content.cloneNode(true));
  $('sidebar-nav').querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.option === option.option);
  });

  if (config.view === 'dashboard-view') {
    $('welcome-name').textContent = currentSession.username;
    $('userid-display').textContent = currentSession.userId;
    $('expires-display').textContent = currentSession.expiresAt
      ? new Date(currentSession.expiresAt).toLocaleString()
      : 'No disponible';
    renderProfiles();
    loadDashboardSummary();
  } else {
    if (config.view === 'companies-view') {
      const isAdmin = activeProfileRole() === 'ADMIN';
      $('new-company-btn').hidden = !isAdmin;
      $('new-company-btn').addEventListener('click', openCompanyModal);
      $('companies-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="edit-company"]');
        const company = currentCompanies.find((item) => Number(item.id) === Number(button?.dataset.companyId));
        if (company) openCompanyEditModal(company);
      });
      $('new-department-btn').addEventListener('click', () => openOrganizationItemModal('department'));
      $('new-position-btn').addEventListener('click', () => openOrganizationItemModal('position'));
      loadCompanies();
      loadDepartments();
      loadPositions();
    } else if (config.view === 'employees-view') {
      $('new-employee-btn').addEventListener('click', openEmployeeModal);
      $('employees-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const employee = currentEmployees.find((item) => Number(item.id) === Number(button.dataset.employeeId));
        if (!employee) return;
        if (button.dataset.action === 'assign-terms') openTermsModal(employee);
        if (button.dataset.action === 'edit-employee') openEmployeeEditModal(employee.id);
        if (button.dataset.action === 'change-employee-status') openEmployeeStatusModal(employee);
      });
      loadEmployees();
    } else if (config.view === 'concepts-view') {
      $('new-concept-btn').addEventListener('click', openConceptModal);
      $('concepts-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="edit-concept"]');
        const concept = currentConcepts.find((item) => Number(item.id) === Number(button?.dataset.conceptId));
        if (concept) openConceptModal(concept);
      });
      $('concepts-catalog-tab').addEventListener('click', () => switchConceptTab('catalog'));
      $('concepts-assignments-tab').addEventListener('click', () => switchConceptTab('assignments'));
      $('concepts-legal-tab').addEventListener('click', () => switchConceptTab('legal'));
      $('assignments-employee').addEventListener('change', loadConceptAssignments);
      $('new-assignment-btn').addEventListener('click', openAssignmentModal);
      $('assignments-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="deactivate-assignment"]');
        if (button) deactivateConceptAssignment(button);
      });
      $('new-legal-rule-btn').addEventListener('click', () => openLegalRuleModal());
      $('legal-rules-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="edit-legal-rule"]');
        const rule = currentLegalRules.find((item) => Number(item.id) === Number(button?.dataset.ruleId));
        if (rule) openLegalRuleModal(rule);
      });
      $('new-legal-parameter-btn').addEventListener('click', () => openLegalParameterModal());
      $('legal-parameters-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="edit-legal-parameter"]');
        const parameter = currentLegalParameters.find((item) => Number(item.id) === Number(button?.dataset.parameterId));
        if (parameter) openLegalParameterModal(parameter);
      });
      loadConcepts();
      loadAssignmentEmployees();
      loadLegalRules();
      loadLegalParameters();
    } else if (config.view === 'time-view') {
      $('new-regular-time-btn').addEventListener('click', openRegularTimeModal);
      $('new-overtime-btn').addEventListener('click', openOvertimeModal);
      $('overtime-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="approve-overtime"]');
        if (button) approveOvertime(button);
      });
      loadRegularHours();
      loadOvertimeHours();
    } else if (config.view === 'loans-view') {
      $('new-loan-btn').hidden = isEmployeeProfile();
      $('new-loan-btn').addEventListener('click', openLoanModal);
      $('loans-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        if (button.dataset.action === 'loan-installments') openLoanInstallments(button.dataset.loanId);
        if (button.dataset.action === 'cancel-loan') cancelLoan(button.dataset.loanId);
      });
      loadLoans();
    } else if (config.view === 'payroll-view') {
      $('new-period-btn').addEventListener('click', openPayrollPeriodModal);
      $('payroll-periods-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        if (button.dataset.action === 'period-novelties') openPayrollNovelties(button.dataset.periodId);
        if (button.dataset.action === 'calculate-period') calculatePayrollPeriod(button.dataset.periodId);
        if (button.dataset.action === 'change-period-status') changePayrollPeriodStatus(button);
      });
      $('new-novelty-btn').addEventListener('click', openPayrollNoveltyModal);
      $('payroll-novelties-panel').hidden = true;
      $('new-bcv-rate-btn').addEventListener('click', registerManualBcvRate);
      $('sync-bcv-btn').addEventListener('click', syncBcvRate);
      loadPayrollPeriods();
      loadPayrollRates();
    } else if (config.view === 'receipts-view') {
      $('receipts-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="receipt-details"]');
        if (button) openReceiptDetails(button.dataset.receiptId);
      });
      loadReceipts();
    } else if (config.view === 'users-view') {
      $('new-user-btn').addEventListener('click', openUserModal);
      $('users-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const user = currentUsers.find((item) => Number(item.id) === Number(button.dataset.userId));
        if (!user) return;
        if (button.dataset.action === 'edit-user') openUserEditModal(user);
        if (button.dataset.action === 'assign-user-profile') openUserProfileModal(user);
        if (button.dataset.action === 'change-user-password') openUserPasswordModal(user);
      });
      loadUsers();
    } else if (config.view === 'permissions-view') {
      $('permissions-methods-tab').addEventListener('click', () => switchPermissionTab('methods'));
      $('permissions-options-tab').addEventListener('click', () => switchPermissionTab('options'));
      $('refresh-permissions-btn').addEventListener('click', loadPermissionsMatrix);
      $('permissions-subsystem-filter').addEventListener('change', renderPermissionsMethodsMatrix);
      $('permissions-search-filter').addEventListener('input', renderPermissionsMethodsMatrix);
      $('permissions-methods-body').addEventListener('change', (event) => {
        const checkbox = event.target.closest('input[data-action="toggle-method-permission"]');
        if (checkbox) toggleMethodPermission(checkbox);
      });
      $('permissions-options-body').addEventListener('change', (event) => {
        const checkbox = event.target.closest('input[data-action="toggle-option-permission"]');
        if (checkbox) toggleOptionPermission(checkbox);
      });
      loadPermissionsMatrix();
    } else if (config.view === 'audit-view') {
      $('audit-filter-btn').addEventListener('click', loadAuditLogs);
      $('audit-reset-btn').addEventListener('click', resetAuditFilters);
      $('audit-filter-table').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') loadAuditLogs();
      });
      $('audit-filter-actor').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') loadAuditLogs();
      });
      $('audit-table-body').addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="audit-details"]');
        if (!button) return;
        const log = currentAuditLogs.find((item) => Number(item.id) === Number(button.dataset.auditId));
        if (log) openAuditDetailModal(log);
      });
      loadAuditLogs();
    }
  }
}

function validateRif(rif) {
  return /^[JVEGP]-\d{8}-\d$/.test(rif);
}

function renderDashboardMetric(container, label, value) {
  const card = document.createElement('div');
  card.className = 'stat-card';
  const title = document.createElement('span');
  title.className = 'stat-label';
  title.textContent = label;
  const result = document.createElement('strong');
  result.textContent = value === null || value === undefined ? '—' : String(value);
  card.append(title, result);
  container.append(card);
}

function formatDashboardMoney(value, currency) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('es-VE', { style: 'currency', currency }).format(amount)
    : '—';
}

async function loadDashboardSummary() {
  const feedback = $('dashboard-feedback');
  const metrics = $('dashboard-metrics');
  metrics.replaceChildren();
  feedback.textContent = 'Cargando resumen…';
  try {
    const summary = await toProcess(58, {});
    if (!metrics.isConnected) return;
    if (!summary || typeof summary !== 'object') {
      throw new Error('El servidor devolvió un resumen de dashboard inválido');
    }

    if (summary.scope === 'EMPLOYEE') {
      renderDashboardMetric(metrics, 'Recibos disponibles', summary.receiptsCount);
      renderDashboardMetric(metrics, 'Préstamos activos', summary.activeLoans);
      renderDashboardMetric(metrics, 'Saldo pendiente (VES)', formatDashboardMoney(summary.pendingLoanVes, 'VES'));
      renderDashboardMetric(metrics, 'Último neto recibido (VES)', summary.latestReceipt
        ? formatDashboardMoney(summary.latestReceipt.netPayVes, 'VES')
        : 'Sin recibos');
    } else {
      renderDashboardMetric(metrics, 'Empleados activos', summary.activeEmployees);
      renderDashboardMetric(metrics, 'Períodos abiertos', summary.openPeriods);
      renderDashboardMetric(metrics, 'Préstamos activos', summary.activeLoans);
      renderDashboardMetric(metrics, 'Horas extra pendientes', summary.pendingOvertime);
      renderDashboardMetric(metrics, 'Tasa BCV USD/VES', summary.latestBcvRate);
      if (summary.latestRun) {
        renderDashboardMetric(metrics, 'Última nómina (VES)', formatDashboardMoney(summary.latestRun.totalNetVes, 'VES'));
        renderDashboardMetric(metrics, 'Recibos de la última nómina', summary.latestRun.receiptsCount);
      }
    }
    feedback.textContent = '';
  } catch (error) {
    const currentFeedback = $('dashboard-feedback');
    if (currentFeedback) currentFeedback.textContent = error.message;
  }
}

function openCompanyModal() {
  editingCompanyId = null;
  $('company-form').reset();
  $('modal-error').textContent = '';
  $('modal-title').textContent = 'Nueva empresa';
  $('save-company-btn').textContent = 'Guardar empresa';
  $('company-modal').showModal();
  $('company-name').focus();
}

function openCompanyEditModal(company) {
  editingCompanyId = Number(company.id);
  $('company-form').reset();
  $('modal-error').textContent = '';
  $('modal-title').textContent = 'Editar empresa';
  $('save-company-btn').textContent = 'Guardar cambios';
  $('company-name').value = company.legalName || '';
  $('company-rif').value = company.rif || '';
  $('company-ivss').value = company.ivssEmployerNo || '';
  $('company-address').value = company.address || '';
  $('company-modal').showModal();
  $('company-name').focus();
}

async function loadCompanies() {
  const tbody = $('companies-table-body');
  tbody.replaceChildren();
  $('companies-feedback').textContent = 'Cargando empresas…';
  try {
    const companies = await toProcess(1, {});
    if (!Array.isArray(companies)) {
      throw new Error('El servidor devolvió un listado de empresas inválido');
    }
    if (!tbody.isConnected) return;
    currentCompanies = companies;
    if (!companies.length) {
      $('companies-feedback').textContent = 'No hay empresas registradas.';
      return;
    }
    $('companies-feedback').textContent = `${companies.length} empresa${companies.length === 1 ? '' : 's'} registrada${companies.length === 1 ? '' : 's'}.`;

    for (const company of companies) {
      const tr = document.createElement('tr');
      for (const value of [
        company.legalName,
        company.rif,
        company.ivssEmployerNo,
        company.address,
      ]) {
        const td = document.createElement('td');
        td.textContent = value || '—';
        tr.append(td);
      }
      const actions = document.createElement('td');
      if (activeProfileRole() === 'ADMIN') {
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'btn-secondary';
        editButton.dataset.action = 'edit-company';
        editButton.dataset.companyId = company.id;
        editButton.textContent = 'Editar';
        actions.append(editButton);
      } else {
        actions.textContent = '—';
      }
      tr.append(actions);
      tbody.append(tr);
    }
  } catch (error) {
    if ($('companies-feedback')) $('companies-feedback').textContent = error.message;
  }
}

async function loadOrganizationCatalog(tx, tbodyId, feedbackId, emptyMessage) {
  const tbody = $(tbodyId);
  tbody.replaceChildren();
  $(feedbackId).textContent = 'Cargando…';
  try {
    const items = await toProcess(tx, {});
    if (!Array.isArray(items)) {
      throw new Error('El servidor devolvió un catálogo organizacional inválido');
    }
    if (!tbody.isConnected) return;
    if (!items.length) {
      $(feedbackId).textContent = emptyMessage;
      return;
    }
    $(feedbackId).textContent = `${items.length} registro${items.length === 1 ? '' : 's'}.`;
    for (const item of items) {
      const row = document.createElement('tr');
      const companyCell = document.createElement('td');
      companyCell.textContent = item.companyName || '—';
      const nameCell = document.createElement('td');
      nameCell.textContent = item.name || '—';
      row.append(companyCell, nameCell);
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $(feedbackId);
    if (feedback) feedback.textContent = error.message;
  }
}

function loadDepartments() {
  return loadOrganizationCatalog(4, 'departments-table-body', 'departments-feedback', 'No hay departamentos registrados.');
}

function loadPositions() {
  return loadOrganizationCatalog(6, 'positions-table-body', 'positions-feedback', 'No hay cargos registrados.');
}

async function openOrganizationItemModal(type) {
  organizationItemType = type;
  $('organization-item-form').reset();
  $('organization-item-error').textContent = '';
  $('organization-item-modal-title').textContent = type === 'department'
    ? 'Nuevo departamento'
    : 'Nuevo cargo';
  $('organization-item-name-label').textContent = type === 'department'
    ? 'Nombre del departamento'
    : 'Nombre del cargo';
  const companySelect = $('organization-item-company');
  const saveButton = $('save-organization-item-btn');
  companySelect.disabled = true;
  saveButton.disabled = true;
  companySelect.replaceChildren(new Option('Cargando empresas…', ''));
  $('organization-item-modal').showModal();

  try {
    const companies = await toProcess(1, {});
    if (!Array.isArray(companies)) {
      throw new Error('El servidor devolvió un listado de empresas inválido');
    }
    companySelect.replaceChildren(new Option('Selecciona una empresa', ''));
    for (const company of companies) {
      companySelect.append(new Option(`${company.legalName} (${company.rif})`, String(company.id)));
    }
    if (!companies.length) {
      $('organization-item-error').textContent = 'Registra una empresa antes de crear este elemento.';
    } else {
      if (companies.length === 1) companySelect.value = String(companies[0].id);
      saveButton.disabled = false;
    }
  } catch (error) {
    $('organization-item-error').textContent = error.message;
  } finally {
    companySelect.disabled = false;
  }
}

async function submitOrganizationItemForm(event) {
  event.preventDefault();
  $('organization-item-error').textContent = '';
  const dto = {
    companyId: Number($('organization-item-company').value),
    name: $('organization-item-name').value.trim(),
  };
  if (!Number.isInteger(dto.companyId) || dto.companyId <= 0) {
    $('organization-item-error').textContent = 'Selecciona una empresa.';
    return;
  }
  if (dto.name.length < 2 || dto.name.length > 120) {
    $('organization-item-error').textContent = 'El nombre debe tener entre 2 y 120 caracteres.';
    return;
  }

  const isDepartment = organizationItemType === 'department';
  const tx = isDepartment ? 5 : 7;
  const saveButton = $('save-organization-item-btn');
  saveButton.disabled = true;
  try {
    await toProcess(tx, dto);
    $('organization-item-modal').close();
    showToast(isDepartment ? 'Departamento creado correctamente.' : 'Cargo creado correctamente.', 'success');
    if (location.hash === '#/empresas') {
      if (isDepartment) await loadDepartments();
      else await loadPositions();
    }
  } catch (error) {
    $('organization-item-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

function renderEmployees(employees) {
  const tbody = $('employees-table-body');
  tbody.replaceChildren();

  if (!employees.length) {
    $('employees-feedback').textContent = 'No hay empleados registrados.';
    return;
  }

  $('employees-feedback').textContent = `${employees.length} empleado${employees.length === 1 ? '' : 's'} registrado${employees.length === 1 ? '' : 's'}.`;
  const contractTypes = { FIXED: 'Fijo', HOURLY: 'Por hora' };
  const frequencies = { WEEKLY: 'Semanal', BIWEEKLY: 'Quincenal', MONTHLY: 'Mensual' };
  const statuses = {
    ACTIVE: 'Activo',
    SUSPENDED: 'Suspendido',
    ON_LEAVE: 'De permiso',
    TERMINATED: 'Terminado',
  };

  for (const employee of employees) {
    const row = document.createElement('tr');
    const values = [
      [employee.firstName, employee.lastName].filter(Boolean).join(' ') || '—',
      employee.nationalId || '—',
      employee.employeeCode || '—',
      contractTypes[employee.salaryType] || 'Sin términos',
      frequencies[employee.payFrequency] || 'Sin términos',
      statuses[employee.status] || employee.status || '—',
    ];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const actionCell = document.createElement('td');
    const actionGroup = document.createElement('div');
    actionGroup.className = 'action-group';
    for (const [action, label] of [
      ['edit-employee', 'Editar'],
      ['change-employee-status', 'Estado'],
      ['assign-terms', 'Términos'],
    ]) {
      const actionButton = document.createElement('button');
      actionButton.type = 'button';
      actionButton.className = 'btn-secondary';
      actionButton.dataset.action = action;
      actionButton.dataset.employeeId = employee.id;
      actionButton.textContent = label;
      actionGroup.append(actionButton);
    }
    actionCell.append(actionGroup);
    row.append(actionCell);
    tbody.append(row);
  }
}

async function loadEmployees() {
  const tbody = $('employees-table-body');
  tbody.replaceChildren();
  currentEmployees = [];
  $('employees-feedback').textContent = 'Cargando empleados…';

  try {
    const employees = await toProcess(10, {});
    if (!Array.isArray(employees)) {
      throw new Error('El servidor devolvió un listado de empleados inválido');
    }
    if (!tbody.isConnected) return;
    currentEmployees = employees;
    renderEmployees(employees);
  } catch (error) {
    if ($('employees-feedback')) $('employees-feedback').textContent = error.message;
  }
}

function updateConceptCategories() {
  const kind = $('concept-kind').value;
  const categorySelect = $('concept-category');
  const categories = CONCEPT_CATEGORIES[kind] || [];
  categorySelect.replaceChildren(new Option('Selecciona una categoría', ''));
  for (const category of categories) {
    categorySelect.append(new Option(CONCEPT_CATEGORY_LABELS[category], category));
  }

  const salarySelect = $('concept-is-salary');
  salarySelect.value = kind === 'EARNING' ? 'true' : 'false';
  salarySelect.disabled = kind !== 'EARNING';
}

async function loadConcepts() {
  const tbody = $('concepts-table-body');
  tbody.replaceChildren();
  $('concepts-feedback').textContent = 'Cargando conceptos…';

  try {
    const concepts = await toProcess(20, {});
    if (!Array.isArray(concepts)) {
      throw new Error('El servidor devolvió un listado de conceptos inválido');
    }
    if (!tbody.isConnected) return;
    currentConcepts = concepts;
    if (!concepts.length) {
      $('concepts-feedback').textContent = 'No hay conceptos registrados.';
      return;
    }

    $('concepts-feedback').textContent = `${concepts.length} concepto${concepts.length === 1 ? '' : 's'} registrado${concepts.length === 1 ? '' : 's'}.`;
    for (const concept of concepts) {
      const row = document.createElement('tr');
      const codeCell = document.createElement('td');
      codeCell.textContent = concept.code || '—';
      const nameCell = document.createElement('td');
      nameCell.textContent = concept.name || '—';
      const kindCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'badge';
      if (concept.kind === 'EARNING') {
        badge.classList.add('badge-success');
        badge.textContent = '+ Acredita';
      } else if (concept.kind === 'DEDUCTION') {
        badge.classList.add('badge-danger');
        badge.textContent = '- Debita';
      } else {
        badge.classList.add('badge-role');
        badge.textContent = concept.kind === 'EMPLOYER_CONTRIBUTION'
          ? 'Aporte patronal'
          : concept.kind || 'Tipo desconocido';
      }
      kindCell.append(badge);
      const salaryCell = document.createElement('td');
      salaryCell.textContent = concept.isSalary ? 'Sí' : 'No';
      const activeCell = document.createElement('td');
      const statusBadge = document.createElement('span');
      statusBadge.className = `badge ${concept.active ? 'badge-active' : 'badge-warning'}`;
      statusBadge.textContent = concept.active ? 'Activo' : 'Inactivo';
      activeCell.append(statusBadge);
      const actions = document.createElement('td');
      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.className = 'btn-secondary';
      editButton.dataset.action = 'edit-concept';
      editButton.dataset.conceptId = concept.id;
      editButton.textContent = 'Editar';
      actions.append(editButton);
      row.append(codeCell, nameCell, kindCell, salaryCell, activeCell, actions);
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('concepts-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

function employeeDisplayName(employee) {
  const name = [employee.firstName, employee.lastName].filter(Boolean).join(' ');
  const code = employee.employeeCode ? `${employee.employeeCode} — ` : '';
  return `${code}${name || `Empleado ${employee.id}`}`;
}

async function loadRegularHours() {
  const tbody = $('regular-time-table-body');
  tbody.replaceChildren();
  $('regular-time-feedback').textContent = 'Cargando horas regulares…';

  try {
    const entries = await toProcess(30, {});
    if (!Array.isArray(entries)) {
      throw new Error('El servidor devolvió un listado de horas regulares inválido');
    }
    if (!tbody.isConnected) return;
    if (!entries.length) {
      $('regular-time-feedback').textContent = 'No hay horas regulares registradas.';
      return;
    }

    $('regular-time-feedback').textContent = `${entries.length} registro${entries.length === 1 ? '' : 's'} de horas regulares.`;
    for (const entry of entries) {
      const row = document.createElement('tr');
      const values = [
        entry.workDate || '—',
        employeeDisplayName(entry),
        entry.regularHours ?? 0,
        entry.nightHours ?? 0,
        entry.isRestDay ? 'Sí' : 'No',
        entry.isHoliday ? 'Sí' : 'No',
      ];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        row.append(cell);
      }
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('regular-time-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

async function loadOvertimeHours() {
  const tbody = $('overtime-table-body');
  tbody.replaceChildren();
  $('overtime-feedback').textContent = 'Cargando horas extra…';

  try {
    const entries = await toProcess(33, {});
    if (!Array.isArray(entries)) {
      throw new Error('El servidor devolvió un listado de horas extra inválido');
    }
    if (!tbody.isConnected) return;
    if (!entries.length) {
      $('overtime-feedback').textContent = 'No hay horas extra registradas.';
      return;
    }

    $('overtime-feedback').textContent = `${entries.length} registro${entries.length === 1 ? '' : 's'} de horas extra.`;
    for (const entry of entries) {
      const row = document.createElement('tr');
      const values = [
        entry.workDate || '—',
        employeeDisplayName(entry),
        entry.overtimeTypeName || entry.overtimeTypeCode || '—',
        entry.hours ?? 0,
      ];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        row.append(cell);
      }

      const statusCell = document.createElement('td');
      const statusBadge = document.createElement('span');
      const isPending = !entry.approvedAt;
      statusBadge.className = `badge ${isPending ? 'badge-pending' : 'badge-success'}`;
      statusBadge.textContent = isPending ? 'Pendiente' : 'Aprobada';
      statusCell.append(statusBadge);
      row.append(statusCell);

      const actionCell = document.createElement('td');
      if (isPending && !entry.payrollRunId) {
        const approveButton = document.createElement('button');
        approveButton.type = 'button';
        approveButton.className = 'btn-secondary';
        approveButton.dataset.action = 'approve-overtime';
        approveButton.dataset.overtimeId = entry.id;
        approveButton.textContent = 'Aprobar';
        actionCell.append(approveButton);
      } else {
        actionCell.textContent = '—';
      }
      row.append(actionCell);
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('overtime-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

async function populateTimeEmployees(selectId) {
  const employees = await toProcess(10, {});
  if (!Array.isArray(employees)) {
    throw new Error('El servidor devolvió un listado de empleados inválido');
  }

  const select = $(selectId);
  select.replaceChildren(new Option('Selecciona un empleado', ''));
  const selectableEmployees = employees.filter((employee) => employee.status !== 'TERMINATED');
  for (const employee of selectableEmployees) {
    select.append(new Option(employeeDisplayName(employee), String(employee.id)));
  }
  return selectableEmployees.length;
}

async function populateOvertimeTypes() {
  const types = await toProcess(32, {});
  if (!Array.isArray(types)) {
    throw new Error('El servidor devolvió un catálogo de horas extra inválido');
  }

  const select = $('overtime-type');
  select.replaceChildren(new Option('Selecciona un tipo', ''));
  for (const type of types) {
    select.append(new Option(`${type.code} — ${type.name}`, String(type.id)));
  }
  return types.length;
}

async function openRegularTimeModal() {
  $('regular-time-form').reset();
  $('regular-time-form-error').textContent = '';
  $('regular-time-modal').showModal();
  const employeeSelect = $('regular-time-employee');
  const saveButton = $('save-regular-time-btn');
  employeeSelect.disabled = true;
  employeeSelect.replaceChildren(new Option('Cargando empleados…', ''));
  saveButton.disabled = true;

  try {
    const employeeCount = await populateTimeEmployees('regular-time-employee');
    if (employeeCount === 0) {
      $('regular-time-form-error').textContent = 'No hay empleados activos para registrar asistencia.';
    } else {
      saveButton.disabled = false;
    }
  } catch (error) {
    $('regular-time-form-error').textContent = error.message;
  } finally {
    employeeSelect.disabled = false;
  }
}

async function openOvertimeModal() {
  $('overtime-form').reset();
  $('overtime-form-error').textContent = '';
  $('overtime-modal').showModal();
  const employeeSelect = $('overtime-employee');
  const typeSelect = $('overtime-type');
  const saveButton = $('save-overtime-btn');
  employeeSelect.disabled = true;
  typeSelect.disabled = true;
  employeeSelect.replaceChildren(new Option('Cargando empleados…', ''));
  typeSelect.replaceChildren(new Option('Cargando tipos…', ''));
  saveButton.disabled = true;

  try {
    const [employeeCount, typeCount] = await Promise.all([
      populateTimeEmployees('overtime-employee'),
      populateOvertimeTypes(),
    ]);
    if (employeeCount === 0) {
      $('overtime-form-error').textContent = 'No hay empleados activos para registrar horas extra.';
    } else if (typeCount === 0) {
      $('overtime-form-error').textContent = 'No hay tipos de hora extra disponibles.';
    } else {
      saveButton.disabled = false;
    }
  } catch (error) {
    $('overtime-form-error').textContent = error.message;
  } finally {
    employeeSelect.disabled = false;
    typeSelect.disabled = false;
  }
}

async function submitRegularTimeForm(event) {
  event.preventDefault();
  $('regular-time-form-error').textContent = '';

  const dto = {
    employeeId: Number($('regular-time-employee').value),
    workDate: $('regular-time-date').value,
    regularHours: Number($('regular-time-hours').value),
    nightHours: Number($('regular-night-hours').value),
    isRestDay: $('regular-time-is-rest-day').value === 'true',
  };
  if (!Number.isInteger(dto.employeeId) || dto.employeeId <= 0) {
    $('regular-time-form-error').textContent = 'Selecciona un empleado.';
    return;
  }
  if (!dto.workDate) {
    $('regular-time-form-error').textContent = 'La fecha de trabajo es obligatoria.';
    return;
  }
  if (
    !Number.isFinite(dto.regularHours) ||
    !Number.isFinite(dto.nightHours) ||
    dto.regularHours < 0 ||
    dto.nightHours < 0 ||
    dto.regularHours > 24 ||
    dto.nightHours > 24
  ) {
    $('regular-time-form-error').textContent = 'Cada tipo de hora debe estar entre 0 y 24.';
    return;
  }
  if (dto.regularHours + dto.nightHours <= 0 || dto.regularHours + dto.nightHours > 24) {
    $('regular-time-form-error').textContent = 'Registra horas mayores a 0 y una suma diaria máxima de 24.';
    return;
  }

  const saveButton = $('save-regular-time-btn');
  saveButton.disabled = true;
  try {
    await toProcess(31, dto);
    $('regular-time-modal').close();
    showToast('Horas regulares registradas correctamente.', 'success');
    if (location.hash === '#/tiempo') await loadRegularHours();
  } catch (error) {
    $('regular-time-form-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

async function submitOvertimeForm(event) {
  event.preventDefault();
  $('overtime-form-error').textContent = '';

  const dto = {
    employeeId: Number($('overtime-employee').value),
    workDate: $('overtime-date').value,
    overtimeTypeId: Number($('overtime-type').value),
    hours: Number($('overtime-hours').value),
  };
  if (!Number.isInteger(dto.employeeId) || dto.employeeId <= 0) {
    $('overtime-form-error').textContent = 'Selecciona un empleado.';
    return;
  }
  if (!dto.workDate) {
    $('overtime-form-error').textContent = 'La fecha de trabajo es obligatoria.';
    return;
  }
  if (!Number.isInteger(dto.overtimeTypeId) || dto.overtimeTypeId <= 0) {
    $('overtime-form-error').textContent = 'Selecciona un tipo de hora extra.';
    return;
  }
  if (!Number.isFinite(dto.hours) || dto.hours < 0.25 || dto.hours > 12) {
    $('overtime-form-error').textContent = 'Las horas extra deben estar entre 0,25 y 12.';
    return;
  }

  const saveButton = $('save-overtime-btn');
  saveButton.disabled = true;
  try {
    await toProcess(34, dto);
    $('overtime-modal').close();
    showToast('Hora extra registrada correctamente.', 'success');
    if (location.hash === '#/tiempo') await loadOvertimeHours();
  } catch (error) {
    $('overtime-form-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

async function approveOvertime(button) {
  const id = Number(button.dataset.overtimeId);
  if (!Number.isInteger(id) || id <= 0) {
    showToast('No se pudo identificar la hora extra.');
    return;
  }

  button.disabled = true;
  try {
    await toProcess(35, { id });
    showToast('Hora extra aprobada correctamente.', 'success');
    if (location.hash === '#/tiempo') await loadOvertimeHours();
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

function openConceptModal(concept = null) {
  editingConceptId = concept ? Number(concept.id) : null;
  $('concept-form').reset();
  $('concept-form-error').textContent = '';
  $('concept-modal-title').textContent = concept ? 'Editar concepto' : 'Nuevo concepto';
  $('save-concept-btn').textContent = concept ? 'Guardar cambios' : 'Guardar concepto';
  if (concept) $('concept-kind').value = concept.kind;
  updateConceptCategories();
  if (concept) {
    $('concept-code').value = concept.code || '';
    $('concept-name').value = concept.name || '';
    $('concept-category').value = concept.category || '';
    $('concept-is-salary').value = String(Boolean(concept.isSalary));
    $('concept-legal-rule-code').value = concept.legalRuleCode || '';
    $('concept-active').value = String(Boolean(concept.active));
  } else {
    $('concept-active').value = 'true';
  }
  $('concept-modal').showModal();
  $('concept-code').focus();
}

async function submitConceptForm(event) {
  event.preventDefault();
  $('concept-form-error').textContent = '';

  const dto = {
    code: $('concept-code').value.trim(),
    name: $('concept-name').value.trim(),
    kind: $('concept-kind').value,
    category: $('concept-category').value,
    isSalary: $('concept-is-salary').value === 'true',
    legalRuleCode: $('concept-legal-rule-code').value.trim() || null,
    active: $('concept-active').value === 'true',
  };
  if (dto.code.length < 2 || dto.code.length > 50) {
    $('concept-form-error').textContent = 'El código debe tener entre 2 y 50 caracteres.';
    return;
  }
  if (dto.name.length < 2 || dto.name.length > 120) {
    $('concept-form-error').textContent = 'El nombre debe tener entre 2 y 120 caracteres.';
    return;
  }
  if (!CONCEPT_CATEGORIES[dto.kind]?.includes(dto.category)) {
    $('concept-form-error').textContent = 'Selecciona una categoría válida para el tipo de concepto.';
    return;
  }
  if (dto.kind !== 'EARNING' && dto.isSalary) {
    $('concept-form-error').textContent = 'Solo los conceptos que acreditan pueden ser salariales.';
    return;
  }
  if (dto.legalRuleCode && (dto.legalRuleCode.length < 2 || dto.legalRuleCode.length > 50)) {
    $('concept-form-error').textContent = 'El código de regla legal debe tener entre 2 y 50 caracteres.';
    return;
  }

  const saveButton = $('save-concept-btn');
  saveButton.disabled = true;
  try {
    if (editingConceptId) {
      await toProcess(22, { id: editingConceptId, ...dto });
    } else {
      await toProcess(21, dto);
    }
    $('concept-modal').close();
    showToast(editingConceptId ? 'Concepto actualizado correctamente.' : 'Concepto creado correctamente.', 'success');
    editingConceptId = null;
    if (location.hash === '#/conceptos') await loadConcepts();
  } catch (error) {
    $('concept-form-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

function switchConceptTab(tab) {
  const tabs = {
    catalog: ['concepts-catalog-tab', 'concepts-catalog-panel'],
    assignments: ['concepts-assignments-tab', 'concepts-assignments-panel'],
    legal: ['concepts-legal-tab', 'concepts-legal-panel'],
  };
  for (const [name, [tabId, panelId]] of Object.entries(tabs)) {
    const selected = name === tab;
    $(tabId).setAttribute('aria-selected', String(selected));
    $(panelId).hidden = !selected;
  }
}

async function loadAssignmentEmployees() {
  const select = $('assignments-employee');
  select.replaceChildren(new Option('Selecciona un empleado', ''));
  $('new-assignment-btn').disabled = true;
  try {
    const employees = await toProcess(10, {});
    if (!Array.isArray(employees)) {
      throw new Error('El servidor devolvió un listado de empleados inválido');
    }
    if (!select.isConnected) return;
    for (const employee of employees) {
      select.append(new Option(employeeDisplayName(employee), String(employee.id)));
    }
    $('assignments-feedback').textContent = employees.length
      ? 'Selecciona un empleado para consultar sus asignaciones.'
      : 'No hay empleados registrados.';
  } catch (error) {
    const feedback = $('assignments-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

async function loadConceptAssignments() {
  const select = $('assignments-employee');
  const tbody = $('assignments-table-body');
  const employeeId = Number(select.value);
  tbody.replaceChildren();
  if (!Number.isInteger(employeeId) || employeeId <= 0) {
    currentAssignmentEmployeeId = null;
    $('new-assignment-btn').disabled = true;
    $('assignments-feedback').textContent = 'Selecciona un empleado para consultar sus asignaciones.';
    return;
  }

  currentAssignmentEmployeeId = employeeId;
  $('new-assignment-btn').disabled = false;
  $('assignments-feedback').textContent = 'Cargando asignaciones…';
  try {
    const assignments = await toProcess(25, { employeeId });
    if (!Array.isArray(assignments)) {
      throw new Error('El servidor devolvió un listado de asignaciones inválido');
    }
    if (!tbody.isConnected) return;
    if (!assignments.length) {
      $('assignments-feedback').textContent = 'Este empleado no tiene conceptos asignados.';
      return;
    }
    $('assignments-feedback').textContent = `${assignments.length} asignación${assignments.length === 1 ? '' : 'es'}.`;
    const today = new Date();
    const todayIso = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    for (const assignment of assignments) {
      const row = document.createElement('tr');
      const modeValue = assignment.mode === 'FIXED_AMOUNT'
        ? `${assignment.amount} ${assignment.currency}`
        : `${Number(assignment.percentage) * 100}% de la base`;
      const frequency = Array.isArray(assignment.appliesTo) && assignment.appliesTo.length
        ? assignment.appliesTo.join(', ')
        : 'Todas';
      const validity = `${assignment.effectiveFrom || '—'} - ${assignment.effectiveTo || 'Vigente'}`;
      for (const value of [
        `${assignment.conceptCode || ''} ${assignment.conceptName || ''}`.trim() || '—',
        modeValue,
        assignment.currency || '—',
        frequency,
        validity,
      ]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      const actionCell = document.createElement('td');
      if (!assignment.effectiveTo || assignment.effectiveTo >= todayIso) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-secondary';
        button.dataset.action = 'deactivate-assignment';
        button.dataset.assignmentId = assignment.id;
        button.textContent = 'Desactivar';
        actionCell.append(button);
      } else {
        actionCell.textContent = 'Inactiva';
      }
      row.append(actionCell);
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('assignments-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

async function openAssignmentModal() {
  if (!currentAssignmentEmployeeId) return;
  $('assignment-form').reset();
  $('assignment-form-error').textContent = '';
  $('assignment-employee-id').value = currentAssignmentEmployeeId;
  $('assignment-concept').replaceChildren(new Option('Cargando conceptos…', ''));
  $('assignment-mode').value = 'FIXED_AMOUNT';
  updateAssignmentMode();
  $('assignment-modal').showModal();
  const saveButton = $('save-assignment-btn');
  saveButton.disabled = true;
  try {
    const concepts = await toProcess(20, { active: true });
    if (!Array.isArray(concepts)) {
      throw new Error('El servidor devolvió un listado de conceptos inválido');
    }
    const assignable = concepts.filter((concept) =>
      concept.active &&
      concept.kind !== 'EMPLOYER_CONTRIBUTION' &&
      ['BONUS', 'OPTIONAL_DEDUCTION', 'OTHER'].includes(concept.category));
    const select = $('assignment-concept');
    select.replaceChildren(new Option('Selecciona un concepto', ''));
    for (const concept of assignable) {
      select.append(new Option(`${concept.code} — ${concept.name}`, String(concept.id)));
    }
    if (!assignable.length) {
      $('assignment-form-error').textContent = 'No hay conceptos activos que puedan asignarse manualmente.';
      return;
    }
    saveButton.disabled = false;
  } catch (error) {
    $('assignment-form-error').textContent = error.message;
  }
}

function updateAssignmentMode() {
  const fixedAmount = $('assignment-mode').value === 'FIXED_AMOUNT';
  $('assignment-amount-group').hidden = !fixedAmount;
  $('assignment-percentage-group').hidden = fixedAmount;
  $('assignment-amount').disabled = !fixedAmount;
  $('assignment-percentage').disabled = fixedAmount;
  if (fixedAmount) $('assignment-percentage').value = '';
  else $('assignment-amount').value = '';
}

async function submitAssignmentForm(event) {
  event.preventDefault();
  $('assignment-form-error').textContent = '';
  const mode = $('assignment-mode').value;
  const dto = {
    employeeId: Number($('assignment-employee-id').value),
    conceptId: Number($('assignment-concept').value),
    mode,
    currency: $('assignment-currency').value,
    effectiveFrom: $('assignment-effective-from').value,
    effectiveTo: $('assignment-effective-to').value || null,
  };
  if (mode === 'FIXED_AMOUNT') dto.amount = Number($('assignment-amount').value);
  else dto.percentage = Number($('assignment-percentage').value);
  const appliesTo = Array.from($('assignment-applies-to').selectedOptions, (option) => option.value);
  if (appliesTo.length) dto.appliesTo = appliesTo;
  const notes = $('assignment-notes').value.trim();
  if (notes) dto.notes = notes;

  if (!Number.isInteger(dto.employeeId) || dto.employeeId <= 0 || !Number.isInteger(dto.conceptId) || dto.conceptId <= 0) {
    $('assignment-form-error').textContent = 'Selecciona un empleado y un concepto.';
    return;
  }
  if (!dto.effectiveFrom || (dto.effectiveTo && dto.effectiveTo < dto.effectiveFrom)) {
    $('assignment-form-error').textContent = 'Revisa las fechas de vigencia.';
    return;
  }
  if (mode === 'FIXED_AMOUNT' && (!Number.isFinite(dto.amount) || dto.amount <= 0)) {
    $('assignment-form-error').textContent = 'El monto debe ser mayor que cero.';
    return;
  }
  if (mode === 'PERCENT_OF_BASE' && (!Number.isFinite(dto.percentage) || dto.percentage <= 0 || dto.percentage > 1)) {
    $('assignment-form-error').textContent = 'El porcentaje debe ser mayor que 0 y máximo 1.';
    return;
  }

  const saveButton = $('save-assignment-btn');
  saveButton.disabled = true;
  try {
    await toProcess(26, dto);
    $('assignment-modal').close();
    showToast('Concepto asignado correctamente.', 'success');
    if (location.hash === '#/conceptos') await loadConceptAssignments();
  } catch (error) {
    $('assignment-form-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

async function deactivateConceptAssignment(button) {
  const id = Number(button.dataset.assignmentId);
  if (!Number.isInteger(id) || id <= 0) {
    showToast('No se pudo identificar la asignación.');
    return;
  }
  if (!window.confirm('¿Desactivar esta asignación desde hoy?')) return;
  button.disabled = true;
  try {
    await toProcess(27, { id });
    showToast('Asignación desactivada correctamente.', 'success');
    if (location.hash === '#/conceptos') await loadConceptAssignments();
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

async function loadLegalRules() {
  const tbody = $('legal-rules-table-body');
  tbody.replaceChildren();
  $('legal-rules-feedback').textContent = 'Cargando reglas…';
  try {
    const rules = await toProcess(23, {});
    if (!Array.isArray(rules)) throw new Error('El servidor devolvió reglas legales inválidas');
    if (!tbody.isConnected) return;
    currentLegalRules = rules;
    if (!rules.length) {
      $('legal-rules-feedback').textContent = 'No hay reglas legales registradas.';
      return;
    }
    $('legal-rules-feedback').textContent = `${rules.length} regla${rules.length === 1 ? '' : 's'} registrada${rules.length === 1 ? '' : 's'}.`;
    for (const rule of rules) {
      const row = document.createElement('tr');
      for (const value of [
        rule.code,
        rule.name,
        `${Number(rule.employeeRate) * 100}%`,
        `${Number(rule.employerRate) * 100}%`,
        rule.baseKind === 'INTEGRAL_SALARY' ? 'Salario integral' : 'Salario normal',
        `${rule.effectiveFrom || '—'} - ${rule.effectiveTo || 'Vigente'}`,
      ]) {
        const cell = document.createElement('td');
        cell.textContent = value || '—';
        row.append(cell);
      }
      const actions = document.createElement('td');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-secondary';
      button.dataset.action = 'edit-legal-rule';
      button.dataset.ruleId = rule.id;
      button.textContent = 'Editar';
      actions.append(button);
      row.append(actions);
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('legal-rules-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

function openLegalRuleModal(rule = null) {
  editingLegalRuleId = rule ? Number(rule.id) : null;
  $('legal-rule-form').reset();
  $('legal-rule-error').textContent = '';
  $('legal-rule-modal-title').textContent = rule ? 'Editar regla legal' : 'Nueva regla legal';
  $('save-legal-rule-btn').textContent = rule ? 'Guardar cambios' : 'Guardar regla';
  $('legal-rule-id').value = rule?.id || '';
  $('legal-rule-code').value = rule?.code || '';
  $('legal-rule-name').value = rule?.name || '';
  $('legal-rule-employee-rate').value = rule?.employeeRate ?? 0;
  $('legal-rule-employer-rate').value = rule?.employerRate ?? 0;
  $('legal-rule-base-kind').value = rule?.baseKind || 'NORMAL_SALARY';
  $('legal-rule-cap').value = rule?.capInMinWages ?? '';
  $('legal-rule-weekly-proration').value = String(Boolean(rule?.weeklyProration));
  $('legal-rule-effective-from').value = rule?.effectiveFrom || '';
  $('legal-rule-effective-to').value = rule?.effectiveTo || '';
  $('legal-rule-modal').showModal();
}

async function submitLegalRuleForm(event) {
  event.preventDefault();
  $('legal-rule-error').textContent = '';
  const dto = {
    code: $('legal-rule-code').value.trim(),
    name: $('legal-rule-name').value.trim(),
    employeeRate: Number($('legal-rule-employee-rate').value),
    employerRate: Number($('legal-rule-employer-rate').value),
    baseKind: $('legal-rule-base-kind').value,
    capInMinWages: $('legal-rule-cap').value === '' ? null : Number($('legal-rule-cap').value),
    weeklyProration: $('legal-rule-weekly-proration').value === 'true',
    effectiveFrom: $('legal-rule-effective-from').value,
    effectiveTo: $('legal-rule-effective-to').value || null,
  };
  if (editingLegalRuleId) dto.id = editingLegalRuleId;
  if (dto.code.length < 2 || dto.code.length > 50 || dto.name.length < 2 || dto.name.length > 120) {
    $('legal-rule-error').textContent = 'Código (2–50) y nombre (2–120) son obligatorios.';
    return;
  }
  if (!Number.isFinite(dto.employeeRate) || dto.employeeRate < 0 || dto.employeeRate > 1 ||
      !Number.isFinite(dto.employerRate) || dto.employerRate < 0 || dto.employerRate > 1) {
    $('legal-rule-error').textContent = 'Las tasas deben estar entre 0 y 1.';
    return;
  }
  if (!dto.effectiveFrom || (dto.effectiveTo && dto.effectiveTo < dto.effectiveFrom)) {
    $('legal-rule-error').textContent = 'Revisa las fechas de vigencia.';
    return;
  }
  if (dto.capInMinWages !== null && (!Number.isFinite(dto.capInMinWages) || dto.capInMinWages <= 0)) {
    $('legal-rule-error').textContent = 'El tope debe ser mayor que cero.';
    return;
  }

  const button = $('save-legal-rule-btn');
  button.disabled = true;
  try {
    await toProcess(24, dto);
    $('legal-rule-modal').close();
    showToast('Regla legal guardada correctamente.', 'success');
    editingLegalRuleId = null;
    if (location.hash === '#/conceptos') await loadLegalRules();
  } catch (error) {
    $('legal-rule-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function loadLegalParameters() {
  const tbody = $('legal-parameters-table-body');
  tbody.replaceChildren();
  $('legal-parameters-feedback').textContent = 'Cargando parámetros…';
  try {
    const parameters = await toProcess(28, {});
    if (!Array.isArray(parameters)) throw new Error('El servidor devolvió parámetros legales inválidos');
    if (!tbody.isConnected) return;
    currentLegalParameters = parameters;
    if (!parameters.length) {
      $('legal-parameters-feedback').textContent = 'No hay parámetros legales registrados.';
      return;
    }
    $('legal-parameters-feedback').textContent = `${parameters.length} parámetro${parameters.length === 1 ? '' : 's'} registrado${parameters.length === 1 ? '' : 's'}.`;
    for (const parameter of parameters) {
      const row = document.createElement('tr');
      for (const value of [
        parameter.code,
        parameter.description || '—',
        parameter.value,
        parameter.currency || '—',
        `${parameter.effectiveFrom || '—'} - ${parameter.effectiveTo || 'Vigente'}`,
      ]) {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        row.append(cell);
      }
      const actions = document.createElement('td');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-secondary';
      button.dataset.action = 'edit-legal-parameter';
      button.dataset.parameterId = parameter.id;
      button.textContent = 'Editar';
      actions.append(button);
      row.append(actions);
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('legal-parameters-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

function openLegalParameterModal(parameter = null) {
  editingLegalParameterId = parameter ? Number(parameter.id) : null;
  $('legal-parameter-form').reset();
  $('legal-parameter-error').textContent = '';
  $('legal-parameter-modal-title').textContent = parameter ? 'Editar parámetro legal' : 'Nuevo parámetro legal';
  $('save-legal-parameter-btn').textContent = parameter ? 'Guardar cambios' : 'Guardar parámetro';
  $('legal-parameter-id').value = parameter?.id || '';
  $('legal-parameter-code').value = parameter?.code || '';
  $('legal-parameter-description').value = parameter?.description || '';
  $('legal-parameter-value').value = parameter?.value ?? '';
  $('legal-parameter-currency').value = parameter?.currency || 'USD';
  $('legal-parameter-effective-from').value = parameter?.effectiveFrom || '';
  $('legal-parameter-effective-to').value = parameter?.effectiveTo || '';
  $('legal-parameter-modal').showModal();
}

async function submitLegalParameterForm(event) {
  event.preventDefault();
  $('legal-parameter-error').textContent = '';
  const dto = {
    code: $('legal-parameter-code').value.trim(),
    description: $('legal-parameter-description').value.trim() || null,
    value: Number($('legal-parameter-value').value),
    currency: $('legal-parameter-currency').value,
    effectiveFrom: $('legal-parameter-effective-from').value,
    effectiveTo: $('legal-parameter-effective-to').value || null,
  };
  if (editingLegalParameterId) dto.id = editingLegalParameterId;
  if (dto.code.length < 2 || dto.code.length > 60) {
    $('legal-parameter-error').textContent = 'El código debe tener entre 2 y 60 caracteres.';
    return;
  }
  if (!Number.isFinite(dto.value) || dto.value < 0) {
    $('legal-parameter-error').textContent = 'El valor debe ser igual o mayor que cero.';
    return;
  }
  if (!dto.effectiveFrom || (dto.effectiveTo && dto.effectiveTo < dto.effectiveFrom)) {
    $('legal-parameter-error').textContent = 'Revisa las fechas de vigencia.';
    return;
  }

  const button = $('save-legal-parameter-btn');
  button.disabled = true;
  try {
    await toProcess(29, dto);
    $('legal-parameter-modal').close();
    showToast('Parámetro legal guardado correctamente.', 'success');
    editingLegalParameterId = null;
    if (location.hash === '#/conceptos') await loadLegalParameters();
  } catch (error) {
    $('legal-parameter-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function openTermsModal(employee) {
  $('terms-form').reset();
  $('terms-form-error').textContent = '';
  $('terms-islr-error').textContent = '';
  $('terms-history-feedback').textContent = 'Cargando historial…';
  $('islr-history-feedback').textContent = 'Cargando historial…';
  $('terms-history-table-body').replaceChildren();
  $('islr-history-table-body').replaceChildren();
  $('terms-islr-percentage').value = '';
  $('terms-islr-effective-to').value = '';
  $('terms-islr-declared-on').value = '';

  if (employee.salaryType) $('terms-salary-type').value = employee.salaryType;
  if (employee.salaryAmount !== null && employee.salaryAmount !== undefined) {
    $('terms-salary-amount').value = employee.salaryAmount;
  }
  if (employee.currency) $('terms-currency').value = employee.currency;
  if (employee.payFrequency) $('terms-frequency').value = employee.payFrequency;
  if (employee.shift) $('terms-shift').value = employee.shift;
  updateTermsHours();
  if (employee.weeklyHours !== null && employee.weeklyHours !== undefined) {
    $('terms-weekly-hours').value = employee.weeklyHours;
  }
  if (employee.dailyHours !== null && employee.dailyHours !== undefined) {
    $('terms-daily-hours').value = employee.dailyHours;
  }
  $('terms-employee-id').value = employee.id;
  $('terms-employee-name').textContent = `${employee.firstName} ${employee.lastName}`;

  const today = new Date();
  const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  $('terms-effective-from').value = employee.hireDate > localToday
    ? employee.hireDate
    : localToday;
  $('terms-islr-effective-from').value = employee.hireDate > localToday
    ? employee.hireDate
    : localToday;
  $('terms-modal').showModal();
  loadTermsOrganizationOptions(employee);
  loadEmployeeTerms(employee.id);
  loadEmployeeIslrHistory(employee.id);
}

async function loadTermsOrganizationOptions(employee) {
  const deptSelect = $('terms-department');
  const posSelect = $('terms-position');
  if (!deptSelect || !posSelect) return;

  deptSelect.disabled = true;
  posSelect.disabled = true;
  deptSelect.replaceChildren(new Option('Cargando departamentos…', ''));
  posSelect.replaceChildren(new Option('Cargando cargos…', ''));

  try {
    const filter = employee.companyId ? { companyId: Number(employee.companyId) } : {};
    const [departments, positions] = await Promise.all([
      toProcess(4, filter),
      toProcess(6, filter),
    ]);

    deptSelect.replaceChildren(new Option('Sin asignar', ''));
    if (Array.isArray(departments)) {
      for (const dept of departments) {
        deptSelect.append(new Option(dept.name, String(dept.id)));
      }
    }
    if (employee.departmentId) deptSelect.value = String(employee.departmentId);

    posSelect.replaceChildren(new Option('Sin asignar', ''));
    if (Array.isArray(positions)) {
      for (const pos of positions) {
        posSelect.append(new Option(pos.name, String(pos.id)));
      }
    }
    if (employee.positionId) posSelect.value = String(employee.positionId);
  } catch {
    deptSelect.replaceChildren(new Option('Sin asignar', ''));
    posSelect.replaceChildren(new Option('Sin asignar', ''));
  } finally {
    deptSelect.disabled = false;
    posSelect.disabled = false;
  }
}

async function loadEmployeeTerms(employeeId) {
  const tbody = $('terms-history-table-body');
  try {
    const terms = await toProcess(15, { employeeId });
    if (!Array.isArray(terms)) {
      throw new Error('El servidor devolvió un historial de términos inválido');
    }
    if (!tbody.isConnected || Number($('terms-employee-id').value) !== Number(employeeId)) return;
    if (!terms.length) {
      $('terms-history-feedback').textContent = 'No hay términos registrados.';
      return;
    }
    $('terms-history-feedback').textContent = '';
    for (const term of terms) {
      const row = document.createElement('tr');
      const salary = `${term.salaryAmount} ${term.currency}`;
      const validity = `${term.effectiveFrom || '—'} - ${term.effectiveTo || 'Vigente'}`;
      const values = [
        term.departmentName || '—',
        term.positionName || '—',
        salary,
        term.payFrequency || '—',
        validity,
      ];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('terms-history-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

async function loadEmployeeIslrHistory(employeeId) {
  try {
    const employee = await toProcess(11, { id: employeeId });
    if (!Array.isArray(employee?.islrHistory)) {
      throw new Error('El servidor devolvió un historial ISLR inválido');
    }
    const tbody = $('islr-history-table-body');
    if (!tbody.isConnected || Number($('terms-employee-id').value) !== Number(employeeId)) return;
    if (!employee.islrHistory.length) {
      $('islr-history-feedback').textContent = 'No hay declaraciones ISLR registradas.';
      return;
    }
    $('islr-history-feedback').textContent = '';
    for (const item of employee.islrHistory) {
      const row = document.createElement('tr');
      const values = [
        `${Number(item.percentage) * 100}%`,
        item.declaredOn || '—',
        `${item.effectiveFrom || '—'} - ${item.effectiveTo || 'Vigente'}`,
      ];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        row.append(cell);
      }
      tbody.append(row);
    }
  } catch (error) {
    const feedback = $('islr-history-feedback');
    if (feedback) feedback.textContent = error.message;
  }
}

async function submitEmployeeIslr() {
  $('terms-islr-error').textContent = '';
  const employeeId = Number($('terms-employee-id').value);
  const dto = {
    employeeId,
    percentage: Number($('terms-islr-percentage').value),
    effectiveFrom: $('terms-islr-effective-from').value,
    effectiveTo: $('terms-islr-effective-to').value || null,
    declaredOn: $('terms-islr-declared-on').value || null,
  };
  if (!Number.isInteger(employeeId) || employeeId <= 0) {
    $('terms-islr-error').textContent = 'No se pudo identificar al empleado.';
    return;
  }
  if (!Number.isFinite(dto.percentage) || dto.percentage < 0 || dto.percentage > 1) {
    $('terms-islr-error').textContent = 'El porcentaje debe estar entre 0 y 1.';
    return;
  }
  if (!dto.effectiveFrom) {
    $('terms-islr-error').textContent = 'La fecha de vigencia es obligatoria.';
    return;
  }
  const employee = currentEmployees.find((item) => Number(item.id) === employeeId);
  if (employee?.hireDate && dto.effectiveFrom < employee.hireDate) {
    $('terms-islr-error').textContent = 'La vigencia debe ser igual o posterior a la fecha de ingreso.';
    return;
  }
  if (dto.effectiveTo && dto.effectiveTo < dto.effectiveFrom) {
    $('terms-islr-error').textContent = 'La fecha final no puede ser anterior a la fecha inicial.';
    return;
  }
  if (!dto.declaredOn) delete dto.declaredOn;

  const button = $('save-islr-btn');
  button.disabled = true;
  try {
    await toProcess(17, dto);
    showToast('Declaración ISLR guardada correctamente.', 'success');
    $('terms-islr-percentage').value = '';
    $('terms-islr-effective-to').value = '';
    $('terms-islr-declared-on').value = '';
    await loadEmployeeIslrHistory(employeeId);
  } catch (error) {
    $('terms-islr-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function updateTermsHours() {
  const defaults = {
    DAY: { weekly: 40, daily: 8 },
    NIGHT: { weekly: 35, daily: 7 },
    MIXED: { weekly: 37.5, daily: 7.5 },
  };
  const selected = defaults[$('terms-shift').value];
  $('terms-weekly-hours').max = selected.weekly;
  $('terms-daily-hours').max = selected.daily;
  $('terms-weekly-hours').value = selected.weekly;
  $('terms-daily-hours').value = selected.daily;
}

async function submitTermsForm(event) {
  event.preventDefault();
  $('terms-form-error').textContent = '';

  const departmentId = Number($('terms-department')?.value);
  const positionId = Number($('terms-position')?.value);
  const params = {
    employeeId: Number($('terms-employee-id').value),
    departmentId: Number.isInteger(departmentId) && departmentId > 0 ? departmentId : null,
    positionId: Number.isInteger(positionId) && positionId > 0 ? positionId : null,
    salaryType: $('terms-salary-type').value,
    salaryAmount: Number($('terms-salary-amount').value),
    currency: $('terms-currency').value,
    payFrequency: $('terms-frequency').value,
    shift: $('terms-shift').value,
    weeklyHours: Number($('terms-weekly-hours').value),
    dailyHours: Number($('terms-daily-hours').value),
    effectiveFrom: $('terms-effective-from').value,
    effectiveTo: $('terms-effective-to').value || null,
  };
  const employee = currentEmployees.find((item) => Number(item.id) === params.employeeId);
  const scheduleLimits = {
    DAY: { weekly: 40, daily: 8 },
    NIGHT: { weekly: 35, daily: 7 },
    MIXED: { weekly: 37.5, daily: 7.5 },
  };
  const limits = scheduleLimits[params.shift];

  if (!Number.isInteger(params.employeeId) || params.employeeId <= 0) {
    $('terms-form-error').textContent = 'No se pudo identificar al empleado.';
    return;
  }
  if (!Number.isFinite(params.salaryAmount) || params.salaryAmount <= 0) {
    $('terms-form-error').textContent = 'El monto salarial debe ser mayor que cero.';
    return;
  }
  if (!Number.isFinite(params.weeklyHours) || params.weeklyHours < 1 || params.weeklyHours > limits.weekly) {
    $('terms-form-error').textContent = `Las horas semanales para esta jornada deben estar entre 1 y ${limits.weekly}.`;
    return;
  }
  if (!Number.isFinite(params.dailyHours) || params.dailyHours < 1 || params.dailyHours > limits.daily) {
    $('terms-form-error').textContent = `Las horas diarias para esta jornada deben estar entre 1 y ${limits.daily}.`;
    return;
  }
  if (!params.effectiveFrom || (employee?.hireDate && params.effectiveFrom < employee.hireDate)) {
    $('terms-form-error').textContent = 'La vigencia debe ser igual o posterior a la fecha de ingreso.';
    return;
  }
  if (params.effectiveTo && params.effectiveTo < params.effectiveFrom) {
    $('terms-form-error').textContent = 'La fecha final no puede ser anterior a la fecha inicial.';
    return;
  }

  const saveButton = $('save-terms-btn');
  saveButton.disabled = true;
  try {
    await toProcess(16, params);
    $('terms-modal').close();
    showToast('Términos laborales asignados correctamente.', 'success');
    if (location.hash === '#/empleados') await loadEmployees();
  } catch (error) {
    $('terms-form-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

async function openEmployeeModal() {
  $('employee-form').reset();
  $('employee-form-error').textContent = '';
  $('employee-company-error').textContent = '';
  $('employee-modal').showModal();
  $('employee-first-name').focus();

  const companySelect = $('employee-company');
  const saveButton = $('save-employee-btn');
  companySelect.replaceChildren(new Option('Cargando empresas…', ''));
  companySelect.disabled = true;
  saveButton.disabled = true;

  try {
    const companies = await toProcess(1, {});
    if (!Array.isArray(companies)) {
      throw new Error('El servidor devolvió un listado de empresas inválido');
    }

    companySelect.replaceChildren(new Option('Selecciona una empresa', ''));
    for (const company of companies) {
      const option = new Option(
        `${company.legalName} (${company.rif})`,
        String(company.id)
      );
      companySelect.append(option);
    }

    if (companies.length === 0) {
      $('employee-company-error').textContent = 'Registra una empresa antes de crear empleados.';
    } else {
      if (companies.length === 1) companySelect.value = String(companies[0].id);
      saveButton.disabled = false;
    }
  } catch (error) {
    $('employee-company-error').textContent = error.message;
    companySelect.replaceChildren(new Option('No se pudieron cargar las empresas', ''));
  } finally {
    companySelect.disabled = false;
  }
}

async function submitEmployeeForm(event) {
  event.preventDefault();
  $('employee-form-error').textContent = '';

  const rif = $('employee-rif').value.trim().toUpperCase();
  const bankName = $('employee-bank-name').value.trim();
  const accountNo = $('employee-account-no').value.trim();
  const dto = {
    companyId: Number($('employee-company').value),
    employeeCode: $('employee-code').value.trim(),
    nationalId: $('employee-national-id').value.trim().toUpperCase(),
    firstName: $('employee-first-name').value.trim(),
    lastName: $('employee-last-name').value.trim(),
    rif: rif || null,
    ivssNo: $('employee-ivss').value.trim() || null,
    birthDate: $('employee-birth-date').value || null,
    hireDate: $('employee-hire-date').value,
    email: $('employee-email').value.trim() || null,
    phone: $('employee-phone').value.trim() || null,
    terminationDate: $('employee-termination-date').value || null,
    bankAccount: bankName && accountNo
      ? {
          bankName,
          accountNo,
          accountType: $('employee-account-type').value.trim() || 'CORRIENTE',
          currency: $('employee-currency').value,
        }
      : null,
  };

  if (!Number.isInteger(dto.companyId) || dto.companyId <= 0) {
    $('employee-form-error').textContent = 'Selecciona una empresa.';
    return;
  }
  if (!dto.employeeCode || dto.employeeCode.length > 40) {
    $('employee-form-error').textContent = 'El código de empleado es obligatorio (máximo 40 caracteres).';
    return;
  }
  if (dto.firstName.length < 2 || dto.firstName.length > 100) {
    $('employee-form-error').textContent = 'El nombre debe tener entre 2 y 100 caracteres.';
    return;
  }
  if (dto.lastName.length < 2 || dto.lastName.length > 100) {
    $('employee-form-error').textContent = 'El apellido debe tener entre 2 y 100 caracteres.';
    return;
  }
  if (!/^[VE]-\d{6,9}$/.test(dto.nationalId)) {
    $('employee-form-error').textContent = 'La cédula debe tener formato V-12345678.';
    return;
  }
  if (dto.rif && !validateRif(dto.rif)) {
    $('employee-form-error').textContent = 'El RIF debe tener formato J-12345678-9.';
    return;
  }
  if (dto.ivssNo && dto.ivssNo.length < 2) {
    $('employee-form-error').textContent = 'El N.º IVSS debe tener al menos 2 caracteres.';
    return;
  }
  if (dto.phone && dto.phone.length < 7) {
    $('employee-form-error').textContent = 'El teléfono debe tener al menos 7 caracteres.';
    return;
  }
  if (!dto.hireDate || (dto.terminationDate && dto.terminationDate < dto.hireDate)) {
    $('employee-form-error').textContent = 'Revisa las fechas de ingreso y egreso.';
    return;
  }
  if (Boolean(bankName) !== Boolean(accountNo) || (accountNo && !/^\d{20}$/.test(accountNo))) {
    $('employee-form-error').textContent = 'La cuenta bancaria requiere banco y exactamente 20 dígitos.';
    return;
  }

  const saveButton = $('save-employee-btn');
  saveButton.disabled = true;
  try {
    await toProcess(12, dto);
    $('employee-modal').close();
    showToast('Empleado creado correctamente.', 'success');
    if (location.hash === '#/empleados') await loadEmployees();
  } catch (error) {
    $('employee-form-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

async function openEmployeeEditModal(employeeId) {
  $('employee-edit-form').reset();
  $('employee-edit-error').textContent = '';
  $('save-employee-edit-btn').disabled = true;
  $('employee-edit-modal').showModal();
  try {
    const employee = await toProcess(11, { id: employeeId });
    if (!employee || typeof employee !== 'object') {
      throw new Error('El servidor devolvió una ficha de empleado inválida');
    }
    $('employee-edit-id').value = employee.id;
    $('employee-edit-code').value = employee.employeeCode || '';
    $('employee-edit-national-id').value = employee.nationalId || '';
    $('employee-edit-first-name').value = employee.firstName || '';
    $('employee-edit-last-name').value = employee.lastName || '';
    $('employee-edit-rif').value = employee.rif || '';
    $('employee-edit-ivss').value = employee.ivssNo || '';
    $('employee-edit-birth-date').value = employee.birthDate || '';
    $('employee-edit-hire-date').value = employee.hireDate || '';
    $('employee-edit-email').value = employee.email || '';
    $('employee-edit-phone').value = employee.phone || '';
    $('employee-edit-termination-date').value = employee.terminationDate || '';
    $('employee-edit-bank-name').value = employee.bankAccount?.bankName || '';
    $('employee-edit-account-no').value = employee.bankAccount?.accountNo || '';
    $('employee-edit-account-type').value = employee.bankAccount?.accountType || 'CORRIENTE';
    $('employee-edit-currency').value = employee.bankAccount?.currency || 'VES';
    $('save-employee-edit-btn').disabled = false;
  } catch (error) {
    $('employee-edit-error').textContent = error.message;
  }
}

async function submitEmployeeEditForm(event) {
  event.preventDefault();
  $('employee-edit-error').textContent = '';
  const bankName = $('employee-edit-bank-name').value.trim();
  const accountNo = $('employee-edit-account-no').value.trim();
  const dto = {
    id: Number($('employee-edit-id').value),
    employeeCode: $('employee-edit-code').value.trim(),
    nationalId: $('employee-edit-national-id').value.trim().toUpperCase(),
    firstName: $('employee-edit-first-name').value.trim(),
    lastName: $('employee-edit-last-name').value.trim(),
    rif: $('employee-edit-rif').value.trim().toUpperCase() || null,
    ivssNo: $('employee-edit-ivss').value.trim() || null,
    birthDate: $('employee-edit-birth-date').value || null,
    hireDate: $('employee-edit-hire-date').value,
    email: $('employee-edit-email').value.trim() || null,
    phone: $('employee-edit-phone').value.trim() || null,
    terminationDate: $('employee-edit-termination-date').value || null,
    bankAccount: bankName && accountNo
      ? {
          bankName,
          accountNo,
          accountType: $('employee-edit-account-type').value.trim() || 'CORRIENTE',
          currency: $('employee-edit-currency').value,
        }
      : null,
  };
  if (!Number.isInteger(dto.id) || dto.id <= 0) {
    $('employee-edit-error').textContent = 'No se pudo identificar al empleado.';
    return;
  }
  if (!dto.employeeCode || dto.employeeCode.length > 40) {
    $('employee-edit-error').textContent = 'El código es obligatorio (máximo 40 caracteres).';
    return;
  }
  if (!/^[VE]-\d{6,9}$/.test(dto.nationalId)) {
    $('employee-edit-error').textContent = 'La cédula debe tener formato V-12345678.';
    return;
  }
  if (dto.firstName.length < 2 || dto.firstName.length > 100 || dto.lastName.length < 2 || dto.lastName.length > 100) {
    $('employee-edit-error').textContent = 'Nombre y apellido deben tener entre 2 y 100 caracteres.';
    return;
  }
  if (dto.rif && !validateRif(dto.rif)) {
    $('employee-edit-error').textContent = 'El RIF debe tener formato J-12345678-9.';
    return;
  }
  if (dto.ivssNo && dto.ivssNo.length < 2) {
    $('employee-edit-error').textContent = 'El N.º IVSS debe tener al menos 2 caracteres.';
    return;
  }
  if (dto.phone && dto.phone.length < 7) {
    $('employee-edit-error').textContent = 'El teléfono debe tener al menos 7 caracteres.';
    return;
  }
  if (!dto.hireDate || (dto.terminationDate && dto.terminationDate < dto.hireDate)) {
    $('employee-edit-error').textContent = 'Revisa las fechas de ingreso y egreso.';
    return;
  }
  if (Boolean(bankName) !== Boolean(accountNo) || (accountNo && !/^\d{20}$/.test(accountNo))) {
    $('employee-edit-error').textContent = 'La cuenta bancaria requiere banco y exactamente 20 dígitos.';
    return;
  }

  const saveButton = $('save-employee-edit-btn');
  saveButton.disabled = true;
  try {
    await toProcess(13, dto);
    $('employee-edit-modal').close();
    showToast('Empleado actualizado correctamente.', 'success');
    if (location.hash === '#/empleados') await loadEmployees();
  } catch (error) {
    $('employee-edit-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

function openEmployeeStatusModal(employee) {
  $('employee-status-form').reset();
  $('employee-status-error').textContent = '';
  $('employee-status-id').value = employee.id;
  $('employee-new-status').value = employee.status || 'ACTIVE';
  $('employee-status-termination-date').value = employee.terminationDate || '';
  $('employee-status-modal').showModal();
}

async function submitEmployeeStatusForm(event) {
  event.preventDefault();
  $('employee-status-error').textContent = '';
  const id = Number($('employee-status-id').value);
  const status = $('employee-new-status').value;
  const terminationDate = $('employee-status-termination-date').value;
  if (!Number.isInteger(id) || id <= 0) {
    $('employee-status-error').textContent = 'No se pudo identificar al empleado.';
    return;
  }
  const dto = { id, status };
  if (status === 'TERMINATED' && terminationDate) dto.terminationDate = terminationDate;

  const saveButton = $('save-employee-status-btn');
  saveButton.disabled = true;
  try {
    await toProcess(14, dto);
    $('employee-status-modal').close();
    showToast('Estado del empleado actualizado.', 'success');
    if (location.hash === '#/empleados') await loadEmployees();
  } catch (error) {
    $('employee-status-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

async function submitCompanyForm(event) {
  event.preventDefault();
  const rif = $('company-rif').value.trim().toUpperCase();
  $('company-rif').value = rif;

  if (!validateRif(rif)) {
    $('modal-error').textContent = 'El RIF debe tener el formato J-12345678-9.';
    return;
  }

  const params = {
    legalName: $('company-name').value.trim(),
    rif,
    ivssEmployerNo: $('company-ivss').value.trim() || null,
    address: $('company-address').value.trim() || null,
  };
  if (params.legalName.length < 2) {
    $('modal-error').textContent = 'El nombre de la empresa debe tener al menos 2 caracteres.';
    return;
  }

  const saveButton = $('save-company-btn');
  saveButton.disabled = true;
  try {
    if (editingCompanyId) {
      await toProcess(3, { id: editingCompanyId, ...params });
    } else {
      await toProcess(2, params);
    }
    $('company-modal').close();
    showToast(editingCompanyId ? 'Empresa actualizada correctamente.' : 'Empresa creada correctamente.', 'success');
    editingCompanyId = null;
    await loadCompanies();
  } catch (error) {
    $('modal-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
  }
}

function activeProfileRole() {
  return currentSession?.activeProfile?.role || currentSession?.activeProfile?.roleCode || '';
}

function isEmployeeProfile() {
  return activeProfileRole() === 'EMPLOYEE';
}

function isoToday() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function appendTableCell(row, value) {
  const cell = document.createElement('td');
  cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
  row.append(cell);
  return cell;
}

function appendStatusBadge(cell, status) {
  cell.replaceChildren();
  const badge = document.createElement('span');
  const normalized = String(status || '').toUpperCase();
  const className = ['ACTIVE', 'PAID_OFF', 'APPROVED', 'PAID'].includes(normalized)
    ? 'badge-success'
    : ['CANCELLED', 'CLOSED'].includes(normalized)
      ? 'badge-danger'
      : normalized === 'SKIPPED'
        ? 'badge-role'
        : 'badge-pending';
  badge.className = `badge ${className}`;
  badge.textContent = normalized.replaceAll('_', ' ') || '—';
  cell.append(badge);
}

async function loadLoans() {
  const tbody = $('loans-table-body');
  tbody.replaceChildren();
  $('loans-feedback').textContent = 'Cargando préstamos…';
  try {
    const loans = await toProcess(40, {});
    if (!Array.isArray(loans)) throw new Error('El servidor devolvió un listado de préstamos inválido');
    if (!tbody.isConnected) return;
    currentLoans = loans;
    if (!loans.length) {
      $('loans-feedback').textContent = 'No hay préstamos registrados.';
      return;
    }

    $('loans-feedback').textContent = `${loans.length} préstamo${loans.length === 1 ? '' : 's'} registrado${loans.length === 1 ? '' : 's'}.`;
    for (const loan of loans) {
      const row = document.createElement('tr');
      appendTableCell(row, `${loan.firstName || ''} ${loan.lastName || ''}`.trim() || loan.employeeCode);
      appendTableCell(row, formatDashboardMoney(loan.principal, loan.currency || 'USD'));
      appendTableCell(row, loan.currency || 'USD');
      appendTableCell(row, `${loan.deductedCount || 0}/${loan.installmentsN || 0}`);
      appendTableCell(row, formatDashboardMoney(loan.pendingAmount, loan.currency || 'USD'));
      appendStatusBadge(appendTableCell(row, ''), loan.status);

      const actions = document.createElement('td');
      const group = document.createElement('div');
      group.className = 'action-group';
      const installmentsButton = document.createElement('button');
      installmentsButton.type = 'button';
      installmentsButton.className = 'btn-secondary';
      installmentsButton.dataset.action = 'loan-installments';
      installmentsButton.dataset.loanId = loan.id;
      installmentsButton.textContent = 'Ver cuotas';
      group.append(installmentsButton);

      if (!isEmployeeProfile() && loan.status === 'ACTIVE') {
        const cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.className = 'btn-secondary';
        cancelButton.dataset.action = 'cancel-loan';
        cancelButton.dataset.loanId = loan.id;
        cancelButton.textContent = 'Cancelar';
        group.append(cancelButton);
      }
      actions.append(group);
      row.append(actions);
      tbody.append(row);
    }
  } catch (error) {
    if ($('loans-feedback')) $('loans-feedback').textContent = error.message;
  }
}

async function openLoanModal() {
  $('loan-form').reset();
  $('loan-form-error').textContent = '';
  $('loan-granted-on').value = isoToday();
  $('loan-first-deduction').value = '';
  $('loan-frequency').value = '';
  $('loan-modal').showModal();
  const employeeSelect = $('loan-employee');
  const saveButton = $('save-loan-btn');
  employeeSelect.disabled = true;
  saveButton.disabled = true;
  employeeSelect.replaceChildren(new Option('Cargando empleados…', ''));
  try {
    const employees = await toProcess(10, {});
    if (!Array.isArray(employees)) throw new Error('El servidor devolvió un listado de empleados inválido');
    employeeSelect.replaceChildren(new Option('Selecciona un empleado', ''));
    for (const employee of employees.filter((item) => item.status !== 'TERMINATED')) {
      employeeSelect.append(new Option(employeeDisplayName(employee), String(employee.id)));
    }
    if (!employees.some((item) => item.status !== 'TERMINATED')) {
      $('loan-form-error').textContent = 'No hay empleados habilitados para recibir préstamos.';
      return;
    }
    saveButton.disabled = false;
  } catch (error) {
    $('loan-form-error').textContent = error.message;
  } finally {
    employeeSelect.disabled = false;
  }
}

async function submitLoanForm(event) {
  event.preventDefault();
  $('loan-form-error').textContent = '';
  const dto = {
    employeeId: Number($('loan-employee').value),
    principal: Number($('loan-principal').value),
    currency: $('loan-currency').value,
    interestRate: Number($('loan-interest-rate').value),
    installmentsN: Number($('loan-installments-count').value),
    grantedOn: $('loan-granted-on').value,
    firstDeduction: $('loan-first-deduction').value,
    notes: $('loan-notes').value.trim() || null,
  };
  if ($('loan-frequency').value) dto.frequency = $('loan-frequency').value;
  if (!Number.isInteger(dto.employeeId) || dto.employeeId <= 0) {
    $('loan-form-error').textContent = 'Selecciona un empleado.';
    return;
  }
  if (!Number.isFinite(dto.principal) || dto.principal <= 0) {
    $('loan-form-error').textContent = 'El monto debe ser mayor que cero.';
    return;
  }
  if (!Number.isFinite(dto.interestRate) || dto.interestRate < 0 || dto.interestRate > 1) {
    $('loan-form-error').textContent = 'La tasa de interés debe estar entre 0 y 1.';
    return;
  }
  if (!Number.isInteger(dto.installmentsN) || dto.installmentsN < 1 || dto.installmentsN > 120) {
    $('loan-form-error').textContent = 'El número de cuotas debe estar entre 1 y 120.';
    return;
  }
  if (!dto.grantedOn || !dto.firstDeduction || dto.firstDeduction < dto.grantedOn) {
    $('loan-form-error').textContent = 'La primera deducción debe ser igual o posterior al otorgamiento.';
    return;
  }

  const button = $('save-loan-btn');
  button.disabled = true;
  try {
    await toProcess(42, dto);
    $('loan-modal').close();
    showToast('Préstamo creado correctamente.', 'success');
    if (location.hash === '#/prestamos') await loadLoans();
  } catch (error) {
    $('loan-form-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function openLoanInstallments(loanIdValue) {
  const loanId = Number(loanIdValue);
  if (!Number.isInteger(loanId) || loanId <= 0) {
    showToast('No se pudo identificar el préstamo.');
    return;
  }
  $('loan-installments-modal').dataset.loanId = String(loanId);
  if (!$('loan-installments-modal').open) $('loan-installments-modal').showModal();
  $('loan-installments-feedback').textContent = 'Cargando cuotas…';
  $('loan-installments-table-body').replaceChildren();
  try {
    const result = await toProcess(41, { loanId });
    if (!result || !Array.isArray(result.installments)) {
      throw new Error('El servidor devolvió un cronograma de cuotas inválido');
    }
    if (!$('loan-installments-table-body').isConnected) return;
    const loan = result.loan || currentLoans.find((item) => Number(item.id) === loanId);
    $('loan-installments-title').textContent = loan
      ? `Cuotas del préstamo #${loan.id}`
      : `Cuotas del préstamo #${loanId}`;
    $('loan-installments-feedback').textContent = result.installments.length
      ? `${result.installments.length} cuota${result.installments.length === 1 ? '' : 's'}.`
      : 'Este préstamo no tiene cuotas.';

    for (const installment of result.installments) {
      const row = document.createElement('tr');
      appendTableCell(row, installment.seq);
      appendTableCell(row, installment.dueDate);
      appendTableCell(row, formatDashboardMoney(installment.amount, loan?.currency || 'USD'));
      appendStatusBadge(appendTableCell(row, ''), installment.status);
      const actions = document.createElement('td');
      if (!isEmployeeProfile() && installment.status === 'PENDING' && loan?.status === 'ACTIVE') {
        const skipButton = document.createElement('button');
        skipButton.type = 'button';
        skipButton.className = 'btn-secondary';
        skipButton.dataset.action = 'skip-installment';
        skipButton.dataset.installmentId = installment.id;
        skipButton.textContent = 'Saltar cuota';
        actions.append(skipButton);
      } else {
        actions.textContent = '—';
      }
      row.append(actions);
      $('loan-installments-table-body').append(row);
    }
  } catch (error) {
    $('loan-installments-feedback').textContent = error.message;
  }
}

async function cancelLoan(loanIdValue) {
  const id = Number(loanIdValue);
  if (!Number.isInteger(id) || id <= 0) {
    showToast('No se pudo identificar el préstamo.');
    return;
  }
  if (!window.confirm('¿Cancelar este préstamo y sus cuotas pendientes?')) return;
  try {
    await toProcess(43, { id });
    showToast('Préstamo cancelado correctamente.', 'success');
    await loadLoans();
  } catch (error) {
    showToast(error.message);
  }
}

async function skipLoanInstallment(installmentIdValue) {
  const installmentId = Number(installmentIdValue);
  if (!Number.isInteger(installmentId) || installmentId <= 0) {
    showToast('No se pudo identificar la cuota.');
    return;
  }
  if (!window.confirm('¿Saltar esta cuota y reprogramarla al final del préstamo?')) return;
  try {
    await toProcess(44, { installmentId });
    showToast('Cuota reprogramada correctamente.', 'success');
    const loanId = Number($('loan-installments-modal').dataset.loanId);
    if (loanId) {
      await loadLoans();
      await openLoanInstallments(loanId);
    }
  } catch (error) {
    showToast(error.message);
  }
}

async function loadPayrollPeriods() {
  const tbody = $('payroll-periods-table-body');
  tbody.replaceChildren();
  $('payroll-periods-feedback').textContent = 'Cargando períodos…';
  try {
    const periods = await toProcess(50, {});
    if (!Array.isArray(periods)) throw new Error('El servidor devolvió un listado de períodos inválido');
    if (!tbody.isConnected) return;
    currentPayrollPeriods = periods;
    if (!periods.length) {
      $('payroll-periods-feedback').textContent = 'No hay períodos de nómina registrados.';
      return;
    }
    $('payroll-periods-feedback').textContent = `${periods.length} período${periods.length === 1 ? '' : 's'} de nómina.`;
    for (const period of periods) {
      const row = document.createElement('tr');
      appendTableCell(row, period.companyName);
      appendTableCell(row, period.frequency);
      appendTableCell(row, `${period.periodStart} – ${period.periodEnd}`);
      appendTableCell(row, period.payDate);
      appendStatusBadge(appendTableCell(row, ''), period.status);
      appendTableCell(row, formatDashboardMoney(period.totalNetUsd, 'USD'));
      appendTableCell(row, formatDashboardMoney(period.totalNetVes, 'VES'));

      const actions = document.createElement('td');
      const group = document.createElement('div');
      group.className = 'action-group';
      if (['OPEN', 'CALCULATED'].includes(period.status)) {
        group.append(makeActionButton('Novedades', 'period-novelties', period.id));
        group.append(makeActionButton('Calcular', 'calculate-period', period.id));
      }
      const nextStatus = { CALCULATED: 'APPROVED', APPROVED: 'PAID', PAID: 'CLOSED' }[period.status];
      if (nextStatus) {
        group.append(makeActionButton(
          { APPROVED: 'Aprobar', PAID: 'Marcar pagada', CLOSED: 'Cerrar' }[nextStatus],
          'change-period-status',
          period.id,
          nextStatus
        ));
      }
      if (group.childElementCount) actions.append(group);
      else actions.textContent = '—';
      row.append(actions);
      tbody.append(row);
    }
  } catch (error) {
    if ($('payroll-periods-feedback')) $('payroll-periods-feedback').textContent = error.message;
  }
}

function makeActionButton(label, action, id, status = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-secondary';
  button.dataset.action = action;
  if (action === 'receipt-details') button.dataset.receiptId = id;
  else button.dataset.periodId = id;
  if (status) button.dataset.status = status;
  button.textContent = label;
  return button;
}

async function openPayrollPeriodModal() {
  $('period-form').reset();
  $('period-form-error').textContent = '';
  $('period-company').replaceChildren(new Option('Cargando empresas…', ''));
  $('period-company').disabled = true;
  $('save-period-btn').disabled = true;
  $('period-modal').showModal();
  try {
    const companies = await toProcess(1, {});
    if (!Array.isArray(companies)) throw new Error('El servidor devolvió un listado de empresas inválido');
    $('period-company').replaceChildren(new Option('Selecciona una empresa', ''));
    for (const company of companies) {
      $('period-company').append(new Option(`${company.legalName} (${company.rif})`, String(company.id)));
    }
    if (!companies.length) {
      $('period-form-error').textContent = 'Registra una empresa antes de crear períodos.';
      return;
    }
    if (companies.length === 1) $('period-company').value = String(companies[0].id);
    $('save-period-btn').disabled = false;
  } catch (error) {
    $('period-form-error').textContent = error.message;
  } finally {
    $('period-company').disabled = false;
  }
}

async function submitPayrollPeriodForm(event) {
  event.preventDefault();
  $('period-form-error').textContent = '';
  const dto = {
    companyId: Number($('period-company').value),
    frequency: $('period-frequency').value,
    periodStart: $('period-start').value,
    periodEnd: $('period-end').value,
  };
  if ($('period-pay-date').value) dto.payDate = $('period-pay-date').value;
  if (!Number.isInteger(dto.companyId) || dto.companyId <= 0 || !dto.periodStart || !dto.periodEnd) {
    $('period-form-error').textContent = 'Empresa y fechas del período son obligatorias.';
    return;
  }
  if (dto.periodEnd < dto.periodStart || (dto.payDate && dto.payDate < dto.periodStart)) {
    $('period-form-error').textContent = 'Revisa el orden de las fechas del período y de pago.';
    return;
  }
  const button = $('save-period-btn');
  button.disabled = true;
  try {
    await toProcess(51, dto);
    $('period-modal').close();
    showToast('Período de nómina creado correctamente.', 'success');
    await loadPayrollPeriods();
  } catch (error) {
    $('period-form-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function openPayrollNovelties(periodIdValue) {
  const periodId = Number(periodIdValue);
  selectedPayrollPeriod = currentPayrollPeriods.find((item) => Number(item.id) === periodId) || null;
  if (!selectedPayrollPeriod) {
    showToast('No se pudo identificar el período.');
    return;
  }
  $('payroll-novelties-panel').hidden = false;
  $('payroll-novelties-title').textContent = `Novedades: ${selectedPayrollPeriod.companyName} — ${selectedPayrollPeriod.periodStart} a ${selectedPayrollPeriod.periodEnd}`;
  await loadPayrollNovelties(periodId);
}

async function loadPayrollNovelties(periodId) {
  const tbody = $('payroll-novelties-table-body');
  tbody.replaceChildren();
  $('payroll-novelties-feedback').textContent = 'Cargando novedades…';
  try {
    const novelties = await toProcess(52, { periodId });
    if (!Array.isArray(novelties)) throw new Error('El servidor devolvió novedades inválidas');
    if (!tbody.isConnected) return;
    if (!novelties.length) {
      $('payroll-novelties-feedback').textContent = 'No hay novedades para este período.';
      return;
    }
    $('payroll-novelties-feedback').textContent = `${novelties.length} novedad${novelties.length === 1 ? '' : 'es'}.`;
    for (const novelty of novelties) {
      const row = document.createElement('tr');
      appendTableCell(row, `${novelty.firstName || ''} ${novelty.lastName || ''}`.trim());
      appendTableCell(row, `${novelty.conceptCode || ''} — ${novelty.conceptName || ''}`);
      appendTableCell(row, formatDashboardMoney(novelty.amount, novelty.currency || 'USD'));
      appendTableCell(row, novelty.reason);
      tbody.append(row);
    }
  } catch (error) {
    if ($('payroll-novelties-feedback')) $('payroll-novelties-feedback').textContent = error.message;
  }
}

async function openPayrollNoveltyModal() {
  if (!selectedPayrollPeriod) return;
  $('novelty-form').reset();
  $('novelty-form-error').textContent = '';
  $('novelty-period-id').value = selectedPayrollPeriod.id;
  $('novelty-modal').showModal();
  const employeeSelect = $('novelty-employee');
  const conceptSelect = $('novelty-concept');
  const saveButton = $('save-novelty-btn');
  employeeSelect.disabled = true;
  conceptSelect.disabled = true;
  saveButton.disabled = true;
  employeeSelect.replaceChildren(new Option('Cargando empleados…', ''));
  conceptSelect.replaceChildren(new Option('Cargando conceptos…', ''));
  try {
    const [employees, concepts] = await Promise.all([toProcess(10, {}), toProcess(20, { active: true })]);
    if (!Array.isArray(employees) || !Array.isArray(concepts)) {
      throw new Error('El servidor devolvió catálogos inválidos');
    }
    const matchingEmployees = employees.filter((employee) =>
      Number(employee.companyId) === Number(selectedPayrollPeriod.companyId) &&
      employee.status !== 'TERMINATED');
    employeeSelect.replaceChildren(new Option('Selecciona un empleado', ''));
    for (const employee of matchingEmployees) {
      employeeSelect.append(new Option(employeeDisplayName(employee), String(employee.id)));
    }
    const manualConcepts = concepts.filter((concept) =>
      concept.active &&
      concept.kind !== 'EMPLOYER_CONTRIBUTION' &&
      ['BONUS', 'OPTIONAL_DEDUCTION', 'OTHER'].includes(concept.category));
    conceptSelect.replaceChildren(new Option('Selecciona un concepto', ''));
    for (const concept of manualConcepts) {
      conceptSelect.append(new Option(`${concept.code} — ${concept.name}`, String(concept.id)));
    }
    if (!matchingEmployees.length) {
      $('novelty-form-error').textContent = 'No hay empleados activos de esta empresa.';
    } else if (!manualConcepts.length) {
      $('novelty-form-error').textContent = 'No hay conceptos manuales activos disponibles.';
    } else {
      saveButton.disabled = false;
    }
  } catch (error) {
    $('novelty-form-error').textContent = error.message;
  } finally {
    employeeSelect.disabled = false;
    conceptSelect.disabled = false;
  }
}

async function submitPayrollNoveltyForm(event) {
  event.preventDefault();
  $('novelty-form-error').textContent = '';
  const dto = {
    periodId: Number($('novelty-period-id').value),
    employeeId: Number($('novelty-employee').value),
    conceptId: Number($('novelty-concept').value),
    amount: Number($('novelty-amount').value),
    currency: $('novelty-currency').value,
    reason: $('novelty-reason').value.trim() || null,
  };
  if (![dto.periodId, dto.employeeId, dto.conceptId].every((id) => Number.isInteger(id) && id > 0)) {
    $('novelty-form-error').textContent = 'Selecciona período, empleado y concepto.';
    return;
  }
  if (!Number.isFinite(dto.amount) || dto.amount <= 0) {
    $('novelty-form-error').textContent = 'El monto debe ser mayor que cero.';
    return;
  }
  const button = $('save-novelty-btn');
  button.disabled = true;
  try {
    await toProcess(53, dto);
    $('novelty-modal').close();
    showToast('Novedad registrada correctamente.', 'success');
    await loadPayrollNovelties(dto.periodId);
  } catch (error) {
    $('novelty-form-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function calculatePayrollPeriod(periodIdValue) {
  const periodId = Number(periodIdValue);
  if (!Number.isInteger(periodId) || periodId <= 0) {
    showToast('No se pudo identificar el período.');
    return;
  }
  $('payroll-operation-feedback').textContent = 'Calculando nómina…';
  try {
    const result = await toProcess(54, { periodId });
    const totals = result.totalsVes || result.totalsUsd || {};
    const currency = result.totalsVes ? 'VES' : 'USD';
    const warningCount = Array.isArray(result.warnings) ? result.warnings.length : 0;
    $('payroll-operation-feedback').textContent =
      `Corrida #${result.run?.runNumber ?? '—'} calculada. Recibos: ${result.receiptsCount ?? 0}. Neto total: ${formatDashboardMoney(totals.netPay, currency)}. Advertencias: ${warningCount}.`;
    showToast('Nómina calculada correctamente.', 'success');
    await Promise.all([loadPayrollPeriods(), loadPayrollRates()]);
    if (location.hash === '#/recibos') await loadReceipts();
  } catch (error) {
    $('payroll-operation-feedback').textContent = error.message;
  }
}

async function changePayrollPeriodStatus(button) {
  const periodId = Number(button.dataset.periodId);
  const status = button.dataset.status;
  if (!Number.isInteger(periodId) || periodId <= 0 || !status) {
    showToast('No se pudo identificar el cambio de estado.');
    return;
  }
  const labels = { APPROVED: 'aprobar', PAID: 'marcar como pagado', CLOSED: 'cerrar' };
  if (!window.confirm(`¿Deseas ${labels[status] || status} este período?`)) return;
  button.disabled = true;
  try {
    await toProcess(55, { periodId, status });
    showToast(`Período actualizado: ${status}.`, 'success');
    await Promise.all([loadPayrollPeriods(), loadPayrollRates()]);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

async function loadPayrollRates() {
  const tbody = $('bcv-rates-table-body');
  tbody.replaceChildren();
  $('bcv-rates-feedback').textContent = 'Cargando tasas BCV…';
  try {
    const rates = await toProcess(59, { limit: 50 });
    if (!Array.isArray(rates)) throw new Error('El servidor devolvió un historial de tasas inválido');
    if (!tbody.isConnected) return;
    if (!rates.length) {
      $('bcv-rates-feedback').textContent = 'No hay tasas BCV registradas.';
      return;
    }
    $('bcv-rates-feedback').textContent = `${rates.length} tasa${rates.length === 1 ? '' : 's'} registradas.`;
    for (const rate of rates) {
      const row = document.createElement('tr');
      appendTableCell(row, rate.rateDate);
      appendTableCell(row, `${rate.fromCcy}/${rate.toCcy}`);
      appendTableCell(row, rate.rate);
      appendTableCell(row, rate.source);
      tbody.append(row);
    }
  } catch (error) {
    if ($('bcv-rates-feedback')) $('bcv-rates-feedback').textContent = error.message;
  }
}

async function registerManualBcvRate() {
  $('bcv-rates-feedback').textContent = '';
  const dto = {
    rate: Number($('bcv-rate-value').value),
    fromCcy: $('bcv-rate-currency').value,
    toCcy: 'VES',
  };
  if ($('bcv-rate-date').value) dto.rateDate = $('bcv-rate-date').value;
  if ($('bcv-rate-source').value.trim()) dto.source = $('bcv-rate-source').value.trim();
  if (!Number.isFinite(dto.rate) || dto.rate <= 0) {
    $('bcv-rates-feedback').textContent = 'La tasa debe ser mayor que cero.';
    return;
  }
  const button = $('new-bcv-rate-btn');
  button.disabled = true;
  try {
    await toProcess(60, dto);
    $('bcv-rate-value').value = '';
    $('bcv-rate-date').value = '';
    $('bcv-rate-source').value = '';
    showToast('Tasa BCV registrada correctamente.', 'success');
    await loadPayrollRates();
  } catch (error) {
    $('bcv-rates-feedback').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function syncBcvRate() {
  const button = $('sync-bcv-btn');
  button.disabled = true;
  $('bcv-rates-feedback').textContent = 'Sincronizando tasa oficial…';
  try {
    await toProcess(60, { force: true });
    showToast('Tasa oficial sincronizada correctamente.', 'success');
    await loadPayrollRates();
  } catch (error) {
    $('bcv-rates-feedback').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function loadReceipts() {
  const tbody = $('receipts-table-body');
  tbody.replaceChildren();
  $('receipts-feedback').textContent = 'Cargando recibos…';
  try {
    const receipts = await toProcess(56, {});
    if (!Array.isArray(receipts)) throw new Error('El servidor devolvió un listado de recibos inválido');
    if (!tbody.isConnected) return;
    if (!receipts.length) {
      $('receipts-feedback').textContent = 'No hay recibos disponibles.';
      return;
    }
    $('receipts-feedback').textContent = `${receipts.length} recibo${receipts.length === 1 ? '' : 's'} disponible${receipts.length === 1 ? '' : 's'}.`;
    for (const receipt of receipts) {
      const row = document.createElement('tr');
      appendTableCell(row, `${receipt.firstName || ''} ${receipt.lastName || ''}`.trim() || receipt.employeeCode);
      appendTableCell(row, `${receipt.periodStart} – ${receipt.periodEnd}`);
      appendTableCell(row, receipt.runNumber);
      appendTableCell(row, formatDashboardMoney(receipt.totalEarnings, receipt.currency || 'USD'));
      appendTableCell(row, formatDashboardMoney(receipt.totalDeductions, receipt.currency || 'USD'));
      appendTableCell(row, formatDashboardMoney(receipt.netPay, receipt.currency || 'USD'));
      appendTableCell(row, formatDashboardMoney(receipt.netPayVes, 'VES'));
      const actions = document.createElement('td');
      actions.append(makeActionButton('Ver detalle', 'receipt-details', receipt.id));
      row.append(actions);
      tbody.append(row);
    }
  } catch (error) {
    if ($('receipts-feedback')) $('receipts-feedback').textContent = error.message;
  }
}

async function openReceiptDetails(receiptIdValue) {
  const receiptId = Number(receiptIdValue);
  if (!Number.isInteger(receiptId) || receiptId <= 0) {
    showToast('No se pudo identificar el recibo.');
    return;
  }
  $('receipt-modal').showModal();
  $('receipt-modal-title').textContent = `Detalle del recibo #${receiptId}`;
  $('receipt-detail-feedback').textContent = 'Cargando detalle…';
  $('receipt-lines-table-body').replaceChildren();
  try {
    const receipt = await toProcess(57, { receiptId });
    if (!receipt || !Array.isArray(receipt.lines)) throw new Error('El servidor devolvió un recibo inválido');
    if (!$('receipt-lines-table-body').isConnected) return;
    $('receipt-detail-summary').textContent =
      `${receipt.firstName} ${receipt.lastName} — ${receipt.periodStart} a ${receipt.periodEnd} — Neto: ${formatDashboardMoney(receipt.netPay, receipt.currency || 'USD')} (${formatDashboardMoney(receipt.netPayVes, 'VES')})`;
    $('receipt-detail-feedback').textContent = `${receipt.lines.length} línea${receipt.lines.length === 1 ? '' : 's'} del recibo.`;
    for (const line of receipt.lines) {
      const row = document.createElement('tr');
      appendTableCell(row, line.conceptCode);
      appendTableCell(row, line.description || line.conceptName);
      appendTableCell(row, line.kind);
      appendTableCell(row, formatDashboardMoney(line.amount, receipt.currency || 'USD'));
      appendTableCell(row, formatDashboardMoney(line.amountVes, 'VES'));
      $('receipt-lines-table-body').append(row);
    }
  } catch (error) {
    $('receipt-detail-feedback').textContent = error.message;
  }
}

async function loadUsers() {
  const tbody = $('users-table-body');
  tbody.replaceChildren();
  $('users-feedback').textContent = 'Cargando usuarios…';
  try {
    const users = await toProcess(70, {});
    if (!Array.isArray(users)) throw new Error('El servidor devolvió un listado de usuarios inválido');
    if (!tbody.isConnected) return;
    currentUsers = users;
    if (!users.length) {
      $('users-feedback').textContent = 'No hay usuarios registrados.';
      return;
    }
    $('users-feedback').textContent = `${users.length} usuario${users.length === 1 ? '' : 's'} registrado${users.length === 1 ? '' : 's'}.`;
    for (const user of users) {
      const row = document.createElement('tr');
      appendTableCell(row, user.username);
      appendTableCell(row, user.email);

      const profilesCell = document.createElement('td');
      const profiles = Array.isArray(user.profiles) ? user.profiles : [];
      if (!profiles.length) {
        profilesCell.textContent = 'Sin perfiles';
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'profile-tags';
        for (const profile of profiles) {
          const badge = document.createElement('span');
          badge.className = 'badge badge-role';
          const detail = profile.employeeId ? ` · Emp #${profile.employeeId}` : '';
          badge.textContent = `${profile.roleName || profile.role} (${profile.displayName || profile.role}${detail})`;
          wrap.append(badge);
        }
        profilesCell.append(wrap);
      }
      row.append(profilesCell);

      const statusCell = document.createElement('td');
      const statusBadge = document.createElement('span');
      statusBadge.className = `badge ${user.active ? 'badge-success' : 'badge-danger'}`;
      statusBadge.textContent = user.active ? 'Activo' : 'Inactivo';
      statusCell.append(statusBadge);
      row.append(statusCell);

      const createdAt = user.createdAt ? new Date(user.createdAt).toLocaleString() : '—';
      appendTableCell(row, createdAt);

      const actionsCell = document.createElement('td');
      const group = document.createElement('div');
      group.className = 'action-group';
      for (const [label, action] of [
        ['Editar', 'edit-user'],
        ['Asignar perfil', 'assign-user-profile'],
        ['Contraseña', 'change-user-password'],
      ]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-secondary';
        btn.dataset.action = action;
        btn.dataset.userId = user.id;
        btn.textContent = label;
        group.append(btn);
      }
      actionsCell.append(group);
      row.append(actionsCell);
      tbody.append(row);
    }
  } catch (error) {
    if ($('users-feedback')) $('users-feedback').textContent = error.message;
  }
}

function openUserModal() {
  $('user-form').reset();
  $('user-active').value = 'true';
  $('user-form-error').textContent = '';
  $('user-modal').showModal();
  $('user-username').focus();
}

async function submitUserForm(event) {
  event.preventDefault();
  $('user-form-error').textContent = '';
  const username = $('user-username').value.trim();
  const password = $('user-password').value;
  const email = $('user-email').value.trim();
  const active = $('user-active').value === 'true';

  if (username.length < 3 || username.length > 100) {
    $('user-form-error').textContent = 'El nombre de usuario debe tener entre 3 y 100 caracteres.';
    return;
  }
  if (password.length < 6 || password.length > 200) {
    $('user-form-error').textContent = 'La contraseña debe tener entre 6 y 200 caracteres.';
    return;
  }

  const dto = { username, password, active };
  if (email) dto.email = email;

  const button = $('save-user-btn');
  button.disabled = true;
  try {
    await toProcess(71, dto);
    $('user-modal').close();
    showToast('Usuario creado correctamente.', 'success');
    await loadUsers();
  } catch (error) {
    $('user-form-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function openUserEditModal(user) {
  $('user-edit-form').reset();
  $('user-edit-error').textContent = '';
  $('user-edit-id').value = user.id;
  $('user-edit-username').value = user.username || '';
  $('user-edit-email').value = user.email || '';
  $('user-edit-active').value = user.active ? 'true' : 'false';
  $('user-edit-modal').showModal();
  $('user-edit-email').focus();
}

async function submitUserEditForm(event) {
  event.preventDefault();
  $('user-edit-error').textContent = '';
  const id = Number($('user-edit-id').value);
  const emailRaw = $('user-edit-email').value.trim();
  const active = $('user-edit-active').value === 'true';

  const dto = {
    id,
    email: emailRaw || null,
    active,
  };

  const button = $('save-user-edit-btn');
  button.disabled = true;
  try {
    await toProcess(72, dto);
    $('user-edit-modal').close();
    showToast('Usuario actualizado correctamente.', 'success');
    await loadUsers();
  } catch (error) {
    $('user-edit-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function openUserProfileModal(user) {
  $('user-profile-form').reset();
  $('user-profile-error').textContent = '';
  $('user-profile-user-id').value = user.id;
  $('user-profile-modal-title').textContent = `Asignar perfil a ${user.username}`;
  const roleSelect = $('user-profile-role');
  const companySelect = $('user-profile-company');
  const employeeSelect = $('user-profile-employee');
  roleSelect.replaceChildren(new Option('Cargando roles…', ''));
  companySelect.replaceChildren(new Option('Cargando empresas…', ''));
  employeeSelect.replaceChildren(new Option('Ninguno', ''));
  roleSelect.disabled = true;
  companySelect.disabled = true;
  employeeSelect.disabled = true;
  $('save-user-profile-btn').disabled = true;
  $('user-profile-modal').showModal();

  try {
    const [matrix, companies, employees] = await Promise.all([
      toProcess(80, {}),
      toProcess(1, {}),
      toProcess(10, {}),
    ]);
    const roles = Array.isArray(matrix?.roles) ? matrix.roles : [];
    roleSelect.replaceChildren(new Option('Selecciona un rol', ''));
    for (const role of roles) {
      roleSelect.append(new Option(`${role.name} (${role.code})`, role.id));
    }

    companySelect.replaceChildren();
    if (Array.isArray(companies) && companies.length) {
      for (const company of companies) {
        companySelect.append(new Option(company.legalName || `Empresa #${company.id}`, company.id));
      }
    } else {
      companySelect.append(new Option('Empresa principal (#1)', '1'));
    }

    employeeSelect.replaceChildren(new Option('Ninguno', ''));
    if (Array.isArray(employees)) {
      for (const emp of employees) {
        employeeSelect.append(new Option(employeeDisplayName(emp), emp.id));
      }
    }

    roleSelect.disabled = false;
    companySelect.disabled = false;
    employeeSelect.disabled = false;
    $('save-user-profile-btn').disabled = false;
    roleSelect.focus();
  } catch (error) {
    $('user-profile-error').textContent = error.message;
  }
}

async function submitUserProfileForm(event) {
  event.preventDefault();
  $('user-profile-error').textContent = '';
  const userId = Number($('user-profile-user-id').value);
  const roleId = Number($('user-profile-role').value);
  const displayName = $('user-profile-display-name').value.trim();
  const companyIdValue = $('user-profile-company').value;
  const employeeIdValue = $('user-profile-employee').value;

  if (!Number.isInteger(roleId) || roleId <= 0) {
    $('user-profile-error').textContent = 'Debes seleccionar un rol.';
    return;
  }
  if (displayName.length < 2 || displayName.length > 120) {
    $('user-profile-error').textContent = 'El nombre del perfil debe tener entre 2 y 120 caracteres.';
    return;
  }

  const dto = { userId, roleId, displayName };
  if (companyIdValue) dto.companyId = Number(companyIdValue);
  if (employeeIdValue) dto.employeeId = Number(employeeIdValue);

  const button = $('save-user-profile-btn');
  button.disabled = true;
  try {
    await toProcess(73, dto);
    $('user-profile-modal').close();
    showToast('Perfil asignado correctamente.', 'success');
    await loadUsers();
  } catch (error) {
    $('user-profile-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function openUserPasswordModal(user) {
  $('user-password-form').reset();
  $('user-password-error').textContent = '';
  $('user-password-user-id').value = user.id;
  $('user-password-modal-title').textContent = `Cambiar contraseña de ${user.username}`;
  $('user-password-modal').showModal();
  $('user-new-password').focus();
}

async function submitUserPasswordForm(event) {
  event.preventDefault();
  $('user-password-error').textContent = '';
  const userId = Number($('user-password-user-id').value);
  const newPassword = $('user-new-password').value;
  const confirmPassword = $('user-confirm-password').value;

  if (newPassword.length < 6 || newPassword.length > 200) {
    $('user-password-error').textContent = 'La nueva contraseña debe tener entre 6 y 200 caracteres.';
    return;
  }
  if (newPassword !== confirmPassword) {
    $('user-password-error').textContent = 'Las contraseñas no coinciden.';
    return;
  }

  const button = $('save-user-password-btn');
  button.disabled = true;
  try {
    await toProcess(74, { userId, newPassword });
    $('user-password-modal').close();
    showToast('Contraseña actualizada correctamente.', 'success');
  } catch (error) {
    $('user-password-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function switchPermissionTab(tab) {
  const tabs = {
    methods: ['permissions-methods-tab', 'permissions-methods-panel'],
    options: ['permissions-options-tab', 'permissions-options-panel'],
  };
  for (const [name, [tabId, panelId]] of Object.entries(tabs)) {
    const selected = name === tab;
    $(tabId).setAttribute('aria-selected', String(selected));
    $(panelId).hidden = !selected;
  }
}

async function loadPermissionsMatrix() {
  if ($('permissions-methods-feedback')) {
    $('permissions-methods-feedback').textContent = 'Cargando matriz de permisos…';
  }
  if ($('permissions-options-feedback')) {
    $('permissions-options-feedback').textContent = 'Cargando opciones…';
  }
  try {
    const matrix = await toProcess(80, {});
    if (!matrix || !Array.isArray(matrix.roles)) {
      throw new Error('El servidor devolvió una matriz de permisos inválida');
    }
    if (!$('permissions-methods-body')?.isConnected) return;
    currentPermissionsMatrix = matrix;
    renderPermissionsMethodsMatrix();
    renderPermissionsOptionsMatrix();
  } catch (error) {
    if ($('permissions-methods-feedback')) $('permissions-methods-feedback').textContent = error.message;
    if ($('permissions-options-feedback')) $('permissions-options-feedback').textContent = error.message;
  }
}

function renderPermissionsMethodsMatrix() {
  const matrix = currentPermissionsMatrix;
  const thead = $('permissions-methods-head');
  const tbody = $('permissions-methods-body');
  if (!matrix || !thead || !tbody) return;

  const subsystemFilter = $('permissions-subsystem-filter')?.value || '';
  const searchFilter = ($('permissions-search-filter')?.value || '').trim().toLowerCase();

  const permSet = new Set(
    (matrix.methodPermissions || []).map((item) => `${item.roleId}:${item.methodId}`),
  );

  const headRow = document.createElement('tr');
  for (const col of ['TX', 'Subsistema', 'Clase', 'Método']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = col;
    headRow.append(th);
  }
  for (const role of matrix.roles) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.className = 'matrix-cell-center';
    th.textContent = role.name || role.code;
    th.title = role.code;
    headRow.append(th);
  }
  thead.replaceChildren(headRow);

  const filteredMethods = (matrix.methods || []).filter((method) => {
    if (subsystemFilter && method.subsystem !== subsystemFilter) return false;
    if (!searchFilter) return true;
    const haystack = `${method.tx} ${method.subsystem} ${method.class} ${method.method}`.toLowerCase();
    return haystack.includes(searchFilter);
  });

  tbody.replaceChildren();
  $('permissions-methods-feedback').textContent =
    `Mostrando ${filteredMethods.length} de ${(matrix.methods || []).length} transacciones.`;

  for (const method of filteredMethods) {
    const row = document.createElement('tr');
    appendTableCell(row, method.tx);
    appendTableCell(row, method.subsystem);
    appendTableCell(row, method.class);
    appendTableCell(row, method.method);

    for (const role of matrix.roles) {
      const td = document.createElement('td');
      td.className = 'matrix-cell-center';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'permission-checkbox';
      checkbox.checked = permSet.has(`${role.id}:${method.id}`);
      checkbox.dataset.action = 'toggle-method-permission';
      checkbox.dataset.roleId = role.id;
      checkbox.dataset.methodId = method.id;
      checkbox.setAttribute('aria-label', `${role.code} — TX ${method.tx} ${method.class}.${method.method}`);
      td.append(checkbox);
      row.append(td);
    }
    tbody.append(row);
  }
}

function renderPermissionsOptionsMatrix() {
  const matrix = currentPermissionsMatrix;
  const thead = $('permissions-options-head');
  const tbody = $('permissions-options-body');
  if (!matrix || !thead || !tbody) return;

  const permSet = new Set(
    (matrix.optionPermissions || []).map((item) => `${item.roleId}:${item.optionId}`),
  );

  const headRow = document.createElement('tr');
  for (const col of ['Subsistema', 'Opción de menú']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = col;
    headRow.append(th);
  }
  for (const role of matrix.roles) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.className = 'matrix-cell-center';
    th.textContent = role.name || role.code;
    th.title = role.code;
    headRow.append(th);
  }
  thead.replaceChildren(headRow);

  const options = matrix.options || [];
  tbody.replaceChildren();
  $('permissions-options-feedback').textContent = `${options.length} opciones de menú configuradas.`;

  for (const option of options) {
    const row = document.createElement('tr');
    appendTableCell(row, option.subsystem);
    appendTableCell(row, option.option);

    for (const role of matrix.roles) {
      const td = document.createElement('td');
      td.className = 'matrix-cell-center';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'permission-checkbox';
      checkbox.checked = permSet.has(`${role.id}:${option.id}`);
      checkbox.dataset.action = 'toggle-option-permission';
      checkbox.dataset.roleId = role.id;
      checkbox.dataset.optionId = option.id;
      checkbox.setAttribute('aria-label', `${role.code} — opción ${option.option}`);
      td.append(checkbox);
      row.append(td);
    }
    tbody.append(row);
  }
}

async function toggleMethodPermission(checkbox) {
  const roleId = Number(checkbox.dataset.roleId);
  const methodId = Number(checkbox.dataset.methodId);
  const allowed = checkbox.checked;
  checkbox.disabled = true;
  try {
    await toProcess(81, { roleId, methodId, allowed });
    if (currentPermissionsMatrix) {
      const list = currentPermissionsMatrix.methodPermissions || [];
      const next = list.filter((item) => !(Number(item.roleId) === roleId && Number(item.methodId) === methodId));
      if (allowed) next.push({ roleId, methodId });
      currentPermissionsMatrix.methodPermissions = next;
    }
    showToast(allowed ? 'Permiso de método concedido.' : 'Permiso de método revocado.', 'success');
  } catch (error) {
    checkbox.checked = !allowed;
    showToast(error.message);
  } finally {
    checkbox.disabled = false;
  }
}

async function toggleOptionPermission(checkbox) {
  const roleId = Number(checkbox.dataset.roleId);
  const optionId = Number(checkbox.dataset.optionId);
  const allowed = checkbox.checked;
  checkbox.disabled = true;
  try {
    await toProcess(82, { roleId, optionId, allowed });
    if (currentPermissionsMatrix) {
      const list = currentPermissionsMatrix.optionPermissions || [];
      const next = list.filter((item) => !(Number(item.roleId) === roleId && Number(item.optionId) === optionId));
      if (allowed) next.push({ roleId, optionId });
      currentPermissionsMatrix.optionPermissions = next;
    }
    showToast(allowed ? 'Permiso de opción concedido.' : 'Permiso de opción revocado.', 'success');
    const activeRoleId = Number(currentSession?.activeProfile?.roleId);
    if (activeRoleId && activeRoleId === roleId) {
      try {
        const sessionRes = await api('/auth/session');
        if (sessionRes?.data?.allowedOptions) {
          allowedOptions = sessionRes.data.allowedOptions;
          renderSidebar();
          $('sidebar-nav').querySelectorAll('.nav-link').forEach((link) => {
            link.classList.toggle('active', link.dataset.option === 'PERMISOS');
          });
        }
      } catch {
        // Ignora fallo de refresco auxiliar del menú
      }
    }
  } catch (error) {
    checkbox.checked = !allowed;
    showToast(error.message);
  } finally {
    checkbox.disabled = false;
  }
}

async function loadAuditLogs() {
  const tbody = $('audit-table-body');
  tbody.replaceChildren();
  $('audit-feedback').textContent = 'Cargando registros de auditoría…';

  const dto = {};
  const tableName = $('audit-filter-table')?.value.trim();
  const action = $('audit-filter-action')?.value;
  const actor = $('audit-filter-actor')?.value.trim();
  const limit = Number($('audit-filter-limit')?.value || 100);
  if (tableName) dto.tableName = tableName;
  if (action) dto.action = action;
  if (actor) dto.actor = actor;
  if (Number.isInteger(limit) && limit > 0) dto.limit = limit;

  try {
    const logs = await toProcess(83, dto);
    if (!Array.isArray(logs)) throw new Error('El servidor devolvió un listado de auditoría inválido');
    if (!tbody.isConnected) return;
    currentAuditLogs = logs;
    if (!logs.length) {
      $('audit-feedback').textContent = 'No se encontraron registros de auditoría con los filtros aplicados.';
      return;
    }
    $('audit-feedback').textContent = `${logs.length} registro${logs.length === 1 ? '' : 's'} de auditoría encontrado${logs.length === 1 ? '' : 's'}.`;
    for (const log of logs) {
      const row = document.createElement('tr');
      appendTableCell(row, log.id);
      appendTableCell(row, log.at ? new Date(log.at).toLocaleString() : '—');
      appendTableCell(row, log.actor || 'system');

      const actionCell = document.createElement('td');
      const badge = document.createElement('span');
      const normalized = String(log.action || '').toUpperCase();
      const badgeClass = normalized === 'INSERT'
        ? 'badge-success'
        : normalized === 'DELETE'
          ? 'badge-danger'
          : 'badge-warning';
      badge.className = `badge ${badgeClass}`;
      badge.textContent = normalized || '—';
      actionCell.append(badge);
      row.append(actionCell);

      appendTableCell(row, log.tableName);
      appendTableCell(row, log.rowId);

      const detailCell = document.createElement('td');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-secondary';
      button.dataset.action = 'audit-details';
      button.dataset.auditId = log.id;
      button.textContent = 'Ver JSON';
      detailCell.append(button);
      row.append(detailCell);

      tbody.append(row);
    }
  } catch (error) {
    if ($('audit-feedback')) $('audit-feedback').textContent = error.message;
  }
}

function resetAuditFilters() {
  $('audit-filter-table').value = '';
  $('audit-filter-action').value = '';
  $('audit-filter-actor').value = '';
  $('audit-filter-limit').value = '100';
  loadAuditLogs();
}

function openAuditDetailModal(log) {
  $('audit-detail-modal-title').textContent = `Auditoría #${log.id} — ${log.tableName}`;
  $('audit-detail-summary').textContent =
    `Acción: ${log.action} · Actor: ${log.actor || 'system'} · Registro ID: ${log.rowId ?? '—'} · Fecha: ${log.at ? new Date(log.at).toLocaleString() : '—'}`;
  $('audit-detail-old').textContent = log.oldData ? JSON.stringify(log.oldData, null, 2) : 'Sin datos anteriores';
  $('audit-detail-new').textContent = log.newData ? JSON.stringify(log.newData, null, 2) : 'Sin datos nuevos';
  $('audit-detail-modal').showModal();
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = $('username').value.trim();
  const password = $('password').value;

  if (!username || !password) {
    showLogin('Usuario y contraseña son obligatorios');
    return;
  }
  if (username.length > 100 || password.length > 200) {
    showLogin('Usuario o contraseña demasiado largos');
    return;
  }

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
  } catch (error) {
    showToast(error.message);
  } finally {
    saveToken(null);
    showLogin();
  }
});

$('profile-select').addEventListener('change', async (event) => {
  const [kind, value] = event.target.value.split(':', 2);
  const payload = kind === 'id' ? { profileId: Number(value) } : { role: value };
  const select = event.target;
  select.disabled = true;

  try {
    const response = await api('/auth/switch-profile', 'POST', payload);
    const result = response.data;
    if (!result?.token || !result.session) {
      throw new Error('El servidor no devolvió el nuevo perfil de sesión');
    }
    saveToken(result.token);
    showApp(result.session, result.allowedOptions);
    showToast('Perfil actualizado correctamente.', 'success');
  } catch (error) {
    showToast(error.message);
    if (currentSession) renderProfiles();
  } finally {
    select.disabled = false;
  }
});

$('close-modal-btn').addEventListener('click', () => $('company-modal').close());
$('cancel-modal-btn').addEventListener('click', () => $('company-modal').close());
$('close-organization-item-modal-btn').addEventListener('click', () => $('organization-item-modal').close());
$('cancel-organization-item-modal-btn').addEventListener('click', () => $('organization-item-modal').close());
$('close-employee-modal-btn').addEventListener('click', () => $('employee-modal').close());
$('cancel-employee-modal-btn').addEventListener('click', () => $('employee-modal').close());
$('close-employee-edit-modal-btn').addEventListener('click', () => $('employee-edit-modal').close());
$('cancel-employee-edit-modal-btn').addEventListener('click', () => $('employee-edit-modal').close());
$('close-employee-status-modal-btn').addEventListener('click', () => $('employee-status-modal').close());
$('cancel-employee-status-modal-btn').addEventListener('click', () => $('employee-status-modal').close());
$('close-terms-modal-btn').addEventListener('click', () => $('terms-modal').close());
$('cancel-terms-modal-btn').addEventListener('click', () => $('terms-modal').close());
$('close-concept-modal-btn').addEventListener('click', () => $('concept-modal').close());
$('cancel-concept-modal-btn').addEventListener('click', () => $('concept-modal').close());
$('close-assignment-modal-btn').addEventListener('click', () => $('assignment-modal').close());
$('cancel-assignment-modal-btn').addEventListener('click', () => $('assignment-modal').close());
$('close-legal-rule-modal-btn').addEventListener('click', () => $('legal-rule-modal').close());
$('cancel-legal-rule-modal-btn').addEventListener('click', () => $('legal-rule-modal').close());
$('close-legal-parameter-modal-btn').addEventListener('click', () => $('legal-parameter-modal').close());
$('cancel-legal-parameter-modal-btn').addEventListener('click', () => $('legal-parameter-modal').close());
$('close-regular-time-modal-btn').addEventListener('click', () => $('regular-time-modal').close());
$('cancel-regular-time-modal-btn').addEventListener('click', () => $('regular-time-modal').close());
$('close-overtime-modal-btn').addEventListener('click', () => $('overtime-modal').close());
$('cancel-overtime-modal-btn').addEventListener('click', () => $('overtime-modal').close());
$('close-loan-modal-btn').addEventListener('click', () => $('loan-modal').close());
$('cancel-loan-modal-btn').addEventListener('click', () => $('loan-modal').close());
$('close-loan-installments-modal-btn').addEventListener('click', () => $('loan-installments-modal').close());
$('loan-installments-table-body').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="skip-installment"]');
  if (button) skipLoanInstallment(button.dataset.installmentId);
});
$('close-period-modal-btn').addEventListener('click', () => $('period-modal').close());
$('cancel-period-modal-btn').addEventListener('click', () => $('period-modal').close());
$('close-novelty-modal-btn').addEventListener('click', () => $('novelty-modal').close());
$('cancel-novelty-modal-btn').addEventListener('click', () => $('novelty-modal').close());
$('close-receipt-modal-btn').addEventListener('click', () => $('receipt-modal').close());
$('cancel-receipt-modal-btn').addEventListener('click', () => $('receipt-modal').close());
$('close-user-modal-btn').addEventListener('click', () => $('user-modal').close());
$('cancel-user-modal-btn').addEventListener('click', () => $('user-modal').close());
$('close-user-edit-modal-btn').addEventListener('click', () => $('user-edit-modal').close());
$('cancel-user-edit-modal-btn').addEventListener('click', () => $('user-edit-modal').close());
$('close-user-profile-modal-btn').addEventListener('click', () => $('user-profile-modal').close());
$('cancel-user-profile-modal-btn').addEventListener('click', () => $('user-profile-modal').close());
$('close-user-password-modal-btn').addEventListener('click', () => $('user-password-modal').close());
$('cancel-user-password-modal-btn').addEventListener('click', () => $('user-password-modal').close());
$('close-audit-detail-modal-btn').addEventListener('click', () => $('audit-detail-modal').close());
$('cancel-audit-detail-modal-btn').addEventListener('click', () => $('audit-detail-modal').close());
$('company-form').addEventListener('submit', submitCompanyForm);
$('organization-item-form').addEventListener('submit', submitOrganizationItemForm);
$('employee-form').addEventListener('submit', submitEmployeeForm);
$('employee-edit-form').addEventListener('submit', submitEmployeeEditForm);
$('employee-status-form').addEventListener('submit', submitEmployeeStatusForm);
$('concept-form').addEventListener('submit', submitConceptForm);
$('concept-kind').addEventListener('change', updateConceptCategories);
$('assignment-form').addEventListener('submit', submitAssignmentForm);
$('assignment-mode').addEventListener('change', updateAssignmentMode);
$('legal-rule-form').addEventListener('submit', submitLegalRuleForm);
$('legal-parameter-form').addEventListener('submit', submitLegalParameterForm);
$('regular-time-form').addEventListener('submit', submitRegularTimeForm);
$('overtime-form').addEventListener('submit', submitOvertimeForm);
$('loan-form').addEventListener('submit', submitLoanForm);
$('period-form').addEventListener('submit', submitPayrollPeriodForm);
$('novelty-form').addEventListener('submit', submitPayrollNoveltyForm);
$('terms-form').addEventListener('submit', submitTermsForm);
$('save-islr-btn').addEventListener('click', submitEmployeeIslr);
$('terms-shift').addEventListener('change', updateTermsHours);
$('user-form').addEventListener('submit', submitUserForm);
$('user-edit-form').addEventListener('submit', submitUserEditForm);
$('user-profile-form').addEventListener('submit', submitUserProfileForm);
$('user-password-form').addEventListener('submit', submitUserPasswordForm);

window.addEventListener('hashchange', routeFromHash);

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
    saveToken(null);
    showLogin();
    showToast(error.message);
  }
}

initialize();
