INSERT INTO permissions(code,description) VALUES ('customers.read','View customers in assigned branch'),('customers.read.all','View customers across the institution'),('customers.manage','Create and update customers in permitted branches');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code IN ('customers.read','customers.read.all','customers.manage');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='BRANCH_OFFICER' AND p.code IN ('customers.read','customers.manage');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='VIEWER' AND p.code='customers.read';
