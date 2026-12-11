// ============================================================
// Configuração do Supabase — guarda de documentos
// ------------------------------------------------------------
// Os arquivos anexos do módulo Documentos ficam no Supabase
// Storage (plano gratuito), bucket privado "documentos".
// O restante do sistema (login e banco) continua no Firebase.
//
// A anon key é pública por design: ela só identifica o projeto
// e o acesso é controlado pelas policies do bucket. Nunca cole
// aqui a service_role key — ela ignora as policies.
// ============================================================

export const supabaseConfig = {
  url: 'https://qrgnlfgzdldrlsqauvph.supabase.co',
  anonKey:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFyZ25sZmd6ZGxkcmxzcWF1dnBoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcwMjMwMTgsImV4cCI6MjExMjU5OTAxOH0.dw4WuQycBPbY67ElFTCC2SD4xGaGEQfF1Ko5z_nRwl4',
  bucket: 'documentos',
};
