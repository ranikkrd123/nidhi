INSERT INTO permissions(code,description) VALUES ('customers.export','Export permitted non-sensitive customer records');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code IN ('ADMIN','BRANCH_OFFICER') AND p.code='customers.export';
