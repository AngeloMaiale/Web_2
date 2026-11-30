CREATE EXTENSION IF NOT EXISTS pgcrypto;
SET search_path = payroll, public;

-- Empresa demo
INSERT INTO company (legal_name, rif, ivss_employer_no, address)
VALUES ('Empresa Demo C.A.', 'J-00000000-0', 'IVSS-J000000000', 'Av. Francisco de Miranda, Caracas');

-- Departamentos y cargos
INSERT INTO department (company_id, name)
SELECT c.id, v.name
  FROM company c
  CROSS JOIN (VALUES ('Tecnología'), ('Administración'), ('Operaciones')) AS v(name)
 WHERE c.rif = 'J-00000000-0';

INSERT INTO job_position (company_id, name)
SELECT c.id, v.name
  FROM company c
  CROSS JOIN (VALUES ('Desarrollador Backend'), ('Analista de Nómina'), ('Operador Técnico')) AS v(name)
 WHERE c.rif = 'J-00000000-0';

-- Parámetros legales base en USD
INSERT INTO statutory_parameter (code, description, value, currency, effective_from) VALUES
  ('MIN_WAGE',        'Salario mínimo referencial (tope IVSS/RPE)', 10.00, 'USD', '2026-01-01'),
  ('UT_VALUE',        'Unidad Tributaria referencial',              0.50, 'USD', '2026-01-01'),
  ('CESTATICKET_USD', 'Bono Cestaticket Socialista mensual',       40.00, 'USD', '2026-01-01');

-- Tasa oficial BCV inicial (respaldo offline inmediato)
INSERT INTO exchange_rate (rate_date, from_ccy, to_ccy, rate, source) VALUES
  ('2026-11-16', 'USD', 'VES', 52.000000, 'BCV'),
  ('2026-11-16', 'EUR', 'VES', 56.500000, 'BCV');

-- Reglas de deducciones legales venezolanas (LOTTT / Parafiscales)
INSERT INTO legal_deduction_rule (
  code, name, employee_rate, employer_rate, base_kind, cap_in_min_wages, weekly_proration, effective_from
) VALUES
  ('IVSS',  'Seguro Social Obligatorio (IVSS)', 0.04,  0.09, 'NORMAL_SALARY',   5.00,  true,  '2026-01-01'),
  ('RPE',   'Régimen Prestacional de Empleo',   0.005, 0.02, 'NORMAL_SALARY',   10.00, true,  '2026-01-01'),
  ('FAOV',  'Fondo de Ahorro para la Vivienda', 0.01,  0.02, 'INTEGRAL_SALARY', NULL,  false, '2026-01-01'),
  ('INCES', 'Aporte INCES',                     0.00,  0.02, 'INTEGRAL_SALARY', NULL,  false, '2026-01-01');

-- Catálogo de conceptos (+ acredita / - debita / aporte patronal)
INSERT INTO concept (code, name, kind, category, is_salary, legal_rule_code, active) VALUES
  ('BASE_SALARY',    'Salario Base',                     'EARNING',               'BASE_SALARY',        true,  NULL,    true),
  ('DAY_OT',         'Horas Extra Diurnas',              'EARNING',               'OVERTIME',           true,  NULL,    true),
  ('NIGHT_OT',       'Horas Extra Nocturnas',            'EARNING',               'OVERTIME',           true,  NULL,    true),
  ('HOLIDAY_OT',     'Horas Extra Feriado/Descanso',     'EARNING',               'OVERTIME',           true,  NULL,    true),
  ('CESTATICKET',    'Cestaticket Socialista',           'EARNING',               'BONUS',              false, NULL,    true),
  ('BONO_PROD',      'Bono de Productividad',            'EARNING',               'BONUS',              true,  NULL,    true),
  ('IVSS',           'IVSS (SSO)',                       'DEDUCTION',             'LEGAL_DEDUCTION',    false, 'IVSS',  true),
  ('IVSS_PAT',       'Aporte Patronal IVSS',             'EMPLOYER_CONTRIBUTION', 'LEGAL_DEDUCTION',    false, 'IVSS',  true),
  ('RPE',            'RPE (Paro Forzoso)',               'DEDUCTION',             'LEGAL_DEDUCTION',    false, 'RPE',   true),
  ('RPE_PAT',        'Aporte Patronal RPE',              'EMPLOYER_CONTRIBUTION', 'LEGAL_DEDUCTION',    false, 'RPE',   true),
  ('FAOV',           'FAOV (BANAVIH)',                   'DEDUCTION',             'LEGAL_DEDUCTION',    false, 'FAOV',  true),
  ('FAOV_PAT',       'Aporte Patronal FAOV',             'EMPLOYER_CONTRIBUTION', 'LEGAL_DEDUCTION',    false, 'FAOV',  true),
  ('INCES_PAT',      'Aporte Patronal INCES',            'EMPLOYER_CONTRIBUTION', 'LEGAL_DEDUCTION',    false, 'INCES', true),
  ('ISLR',           'Retención ISLR (AR-I)',            'DEDUCTION',             'TAX_WITHHOLDING',    false, NULL,    true),
  ('CAJA_AHORRO',    'Caja de Ahorro',                   'DEDUCTION',             'OPTIONAL_DEDUCTION', false, NULL,    true),
  ('LOAN_DEDUCTION', 'Cuota de Préstamo',                'DEDUCTION',             'LOAN',               false, NULL,    true);

-- Tipos de horas extra LOTTT
INSERT INTO overtime_type (code, name, surcharge_rate, concept_id)
SELECT v.code, v.name, v.rate, c.id
  FROM (VALUES
    ('DAY_OT',     'Hora Extra Diurna (+50% LOTTT)',           0.50),
    ('NIGHT_OT',   'Hora Extra Nocturna (+95% LOTTT)',         0.95),
    ('HOLIDAY_OT', 'Hora Extra Feriado o Descanso (+50% LOTTT)', 0.50)
  ) AS v(code, name, rate)
  JOIN concept c ON c.code = v.code;

-- Feriados nacionales base 2026
INSERT INTO holiday (holiday_date, name) VALUES
  ('2026-01-01', 'Año Nuevo'),
  ('2026-04-19', 'Declaración de la Independencia'),
  ('2026-05-01', 'Día del Trabajador'),
  ('2026-07-05', 'Día de la Independencia'),
  ('2026-07-24', 'Natalicio del Libertador'),
  ('2026-12-25', 'Navidad');

-- Empleados demo (salario fijo quincenal/mensual y por hora quincenal/semanal)
INSERT INTO employee (
  company_id, employee_code, national_id, rif, ivss_no,
  first_name, last_name, email, phone, hire_date, status
)
SELECT c.id, v.code, v.nat_id, v.rif, v.ivss, v.fname, v.lname, v.email, v.phone, v.hire_date::date, 'ACTIVE'
  FROM company c
  CROSS JOIN (VALUES
    ('EMP-001', 'V-20123456', 'V-20123456-1', 'IVSS-20123456', 'Carlos', 'Mendoza',  'carlos@demo.local', '04141002030', '2026-01-10'),
    ('EMP-002', 'V-24567890', 'V-24567890-2', 'IVSS-24567890', 'María',  'González', 'maria@demo.local',  '04142003040', '2026-02-01'),
    ('EMP-003', 'V-27890123', NULL,            NULL,            'Luis',   'Ramírez',  'luis@demo.local',   '04123004050', '2026-03-15'),
    ('EMP-004', 'V-29456789', 'V-29456789-4', 'IVSS-29456789', 'Ana',    'Torres',   'ana@demo.local',    '04164005060', '2026-04-01')
  ) AS v(code, nat_id, rif, ivss, fname, lname, email, phone, hire_date)
 WHERE c.rif = 'J-00000000-0';

-- Cuenta bancaria primaria SUDEBAN para EMP-001
INSERT INTO employee_bank_account (employee_id, bank_name, account_no, account_type, currency, is_primary)
SELECT id, 'Banco de Venezuela', '01020123456789012345', 'CORRIENTE', 'VES', true
  FROM employee
 WHERE employee_code = 'EMP-001';

-- Condiciones laborales en USD
INSERT INTO employment_terms (
  employee_id, department_id, position_id,
  salary_type, salary_amount, currency, pay_frequency,
  shift, weekly_hours, daily_hours, effective_from
)
SELECT e.id, d.id, p.id, v.sal_type::salary_type, v.sal_amt, 'USD', v.freq::pay_frequency,
       v.shift::shift_type, v.wh, v.dh, e.hire_date
  FROM (VALUES
    ('EMP-001', 'Tecnología',     'Desarrollador Backend', 'FIXED',  450.00, 'BIWEEKLY', 'DAY',   40.0, 8.0),
    ('EMP-002', 'Administración', 'Analista de Nómina',    'FIXED',  600.00, 'MONTHLY',  'MIXED', 37.5, 7.5),
    ('EMP-003', 'Operaciones',    'Operador Técnico',      'HOURLY',   4.50, 'BIWEEKLY', 'DAY',   40.0, 8.0),
    ('EMP-004', 'Operaciones',    'Operador Técnico',      'HOURLY',   5.00, 'WEEKLY',   'NIGHT', 35.0, 7.0)
  ) AS v(emp_code, dept_name, pos_name, sal_type, sal_amt, freq, shift, wh, dh)
  JOIN employee e ON e.employee_code = v.emp_code
  JOIN department d ON d.company_id = e.company_id AND d.name = v.dept_name
  JOIN job_position p ON p.company_id = e.company_id AND p.name = v.pos_name;

-- Retención AR-I (ISLR) para empleados fijos
INSERT INTO employee_islr_withholding (employee_id, percentage, declared_on, effective_from)
SELECT e.id, v.pct, '2026-01-15', e.hire_date
  FROM (VALUES ('EMP-001', 0.03), ('EMP-002', 0.05)) AS v(emp_code, pct)
  JOIN employee e ON e.employee_code = v.emp_code;

-- Asignaciones recurrentes en USD (Cestaticket $40/mes no salarial y Caja de Ahorro opcional)
INSERT INTO employee_concept (
  employee_id, concept_id, mode, amount, percentage, currency, applies_to, effective_from, notes
)
SELECT e.id, c.id, 'FIXED_AMOUNT', 20.00, NULL, 'USD', ARRAY['BIWEEKLY']::pay_frequency[], e.hire_date, 'Cestaticket quincenal ($40 mensual / 2)'
  FROM employee e, concept c
 WHERE e.employee_code = 'EMP-001' AND c.code = 'CESTATICKET';

INSERT INTO employee_concept (
  employee_id, concept_id, mode, amount, percentage, currency, applies_to, effective_from, notes
)
SELECT e.id, c.id, 'PERCENT_OF_BASE', NULL, 0.05, 'USD', ARRAY['BIWEEKLY']::pay_frequency[], e.hire_date, 'Aporte 5% Caja de Ahorro'
  FROM employee e, concept c
 WHERE e.employee_code = 'EMP-001' AND c.code = 'CAJA_AHORRO';

INSERT INTO employee_concept (
  employee_id, concept_id, mode, amount, percentage, currency, applies_to, effective_from, notes
)
SELECT e.id, c.id, 'FIXED_AMOUNT', 40.00, NULL, 'USD', ARRAY['MONTHLY']::pay_frequency[], e.hire_date, 'Cestaticket mensual'
  FROM employee e, concept c
 WHERE e.employee_code = 'EMP-002' AND c.code = 'CESTATICKET';

-- Asistencia y hora extra aprobada para EMP-003 (por hora) en la quincena 2026-11-16..2026-11-30
INSERT INTO time_entry (employee_id, work_date, regular_hours, night_hours, is_rest_day, is_holiday, source)
SELECT e.id, v.wdate::date, v.reg, v.night, false, false, 'SEED'
  FROM employee e
  CROSS JOIN (VALUES
    ('2026-11-16', 8.0, 0.0),
    ('2026-11-17', 8.0, 0.0),
    ('2026-11-18', 6.0, 2.0),
    ('2026-11-19', 8.0, 0.0),
    ('2026-11-20', 8.0, 0.0)
  ) AS v(wdate, reg, night)
 WHERE e.employee_code = 'EMP-003';

INSERT INTO overtime_entry (employee_id, work_date, overtime_type_id, hours, approved_by, approved_at)
SELECT e.id, '2026-11-20', ot.id, 2.0, 'admin', now()
  FROM employee e, overtime_type ot
 WHERE e.employee_code = 'EMP-003' AND ot.code = 'DAY_OT';

-- Préstamo activo en USD para EMP-001 (4 cuotas de $25)
INSERT INTO loan (employee_id, principal, currency, interest_rate, installments_n, granted_on, first_deduction, status, notes)
SELECT id, 100.00, 'USD', 0.00, 4, '2026-11-15', '2026-11-30', 'ACTIVE', 'Préstamo personal demo'
  FROM employee
 WHERE employee_code = 'EMP-001';

INSERT INTO loan_installment (loan_id, seq, due_date, amount, status)
SELECT l.id, v.seq, v.due_date::date, 25.00, 'PENDING'
  FROM loan l
  JOIN employee e ON e.id = l.employee_id
  CROSS JOIN (VALUES
    (1, '2026-11-30'),
    (2, '2026-12-15'),
    (3, '2026-12-30'),
    (4, '2027-01-15')
  ) AS v(seq, due_date)
 WHERE e.employee_code = 'EMP-001';

-- Período abierto quincenal listo para correr pre-nómina (3 lunes: Nov 16, 23 y 30)
INSERT INTO payroll_period (company_id, frequency, period_start, period_end, pay_date, mondays_count, status)
SELECT id, 'BIWEEKLY', '2026-11-16', '2026-11-30', '2026-11-30', 3, 'OPEN'
  FROM company
 WHERE rif = 'J-00000000-0';

-- Usuarios de desarrollo con hashes bcrypt y vínculo de autoservicio para empleado
INSERT INTO app_user (username, password_hash, email) VALUES
  ('admin',
   public.crypt('Admin123', public.gen_salt('bf', 10)),
   'admin@demo.local');

INSERT INTO user_profile (user_id, role_id, display_name, company_id, data)
SELECT u.id, r.id, v.display_name, c.id, v.data::jsonb
  FROM app_user u
  CROSS JOIN company c
  JOIN (VALUES
    ('ADMIN',           'Administrador Demo', '{"theme":"dark"}'),
    ('PAYROLL_MANAGER', 'Analista de Nómina', '{}')
  ) AS v(role_code, display_name, data) ON true
  JOIN role r ON r.code = v.role_code
 WHERE u.username = 'admin';

INSERT INTO app_user (username, password_hash, email) VALUES
  ('empleado',
   public.crypt('Empleado123', public.gen_salt('bf', 10)),
   'empleado@demo.local');

INSERT INTO user_profile (user_id, role_id, display_name, company_id, employee_id)
SELECT u.id, r.id, 'Carlos Mendoza (Trabajador)', c.id, e.id
  FROM app_user u, role r, company c, employee e
 WHERE u.username = 'empleado' AND r.code = 'EMPLOYEE' AND e.employee_code = 'EMP-001';
