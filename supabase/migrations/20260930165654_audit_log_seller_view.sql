-- Adiciona policy para sellers visualizarem seus próprios registros na audit_log
-- Mantém RLS ativa e não remove policies existentes

-- Policy para sellers verem apenas seus próprios logs
CREATE POLICY "Seller can view own audit logs"
  ON audit_log FOR SELECT
  USING (
    auth.role() = 'authenticated'
    AND audit_log.user_id = auth.uid()
  );
