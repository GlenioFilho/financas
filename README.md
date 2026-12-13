# Finanças do casal

App web (PWA) para controlar as finanças de casa pelo celular: cada um digita o
salário do mês, lança os gastos e o painel faz o resto sozinho — divisão
50/30/20, orçamento sugerido por categoria, quanto sobra, mês a mês e gastos por
pessoa. Os dois celulares veem os mesmos dados em tempo real, cada um com seu login.

- **Sem build:** HTML/CSS/JS puro em `public/`, supabase-js pelo jsDelivr.
- **Banco e login:** Supabase (Postgres + Auth + RLS + Realtime), plano grátis.
- **Hospedagem:** GitHub Pages — cada push no `main` publica a pasta `public/`
  (`.github/workflows/pages.yml`).
- **Moeda:** euro. **Regra:** 50% necessidades / 30% desejos / 20% poupança
  (editável em Ajustes, junto com as categorias e a fatia de cada uma).

Sem `config.js` preenchido o app abre em **modo demo** (dados de exemplo só no
aparelho), útil para ver como fica.

## Colocar no ar (uma vez)

### 1. Supabase
1. Crie uma conta / projeto novo em <https://supabase.com> (região: Europe West — Ireland).
   Use um projeto **separado** do da M6.
2. **SQL Editor → New query**, cole `supabase/schema.sql` inteiro e clique **Run**. Projeto já criado antes da v4? Rode também `supabase/002_due_dates.sql` `003_yearly_bills.sql`, `004_usual_pay.sql`, `005_push_reminders.sql` , `006_repeat_due.sql` e `007_cleanup.sql` (limpeza noturna, mantém o banco pequeno).
3. **Project Settings → API** (ou o botão **Connect**): copie a **Project URL** e a
   **anon / publishable key** para `public/config.js`.
   **Nunca** use a `service_role` / secret key no app.
4. **Authentication → URL Configuration → Site URL**: o endereço do GitHub Pages
   (passo 2), para o link de confirmação do e-mail voltar para o app.
5. Opcional, mais simples: **Authentication → Sign In / Providers → Email** →
   desligue **Confirm email** (aí a conta já entra direto, sem e-mail de confirmação).

### 2. GitHub Pages
1. Crie um repositório novo (pode ser **privado** se a conta tiver Pages para
   privados; senão público — os dados ficam no Supabase, não no repositório).
2. **Settings → Pages → Source: GitHub Actions**.
3. Envie esta pasta:
   ```powershell
   git remote add origin https://github.com/<usuario>/<repo>.git
   git push -u origin main
   ```
4. O endereço fica `https://<usuario>.github.io/<repo>/`.

### 3. Entrar (nome + senha)
O login é com **nome**, não e-mail: o app transforma "Ana Paula" em
`ana.paula@financas.local` (`LOGIN_DOMAIN` em `app.js`). Não existe tela de criar conta
nem "esqueci a senha":
1. Supabase → **Authentication → Users → Add user → Create new user**: e-mail
   `nome@financas.local`, a senha, e **Auto Confirm User** marcado.
2. Você entra no app com seu nome e senha → **Criar nossa casa**. Em Ajustes aparece um código de 6 letras.
3. Sua esposa entra com o nome e a senha dela → **Entrar com código**.
4. No celular: Safari → Compartilhar → **Adicionar à Tela de Início**
   (Android/Chrome: menu → **Instalar app**).
5. Trocar uma senha: Authentication → Users → o usuário → **Reset password** não serve
   (não há e-mail de verdade); apague e crie de novo antes de criar a casa, ou mude pelo SQL.
6. Pode desligar novas contas em **Authentication → Sign In / Providers → Allow new users to sign up**.
   (Mesmo ligado, um estranho só veria a casa dele: a RLS isola os dados.)

## Como os números são calculados
- **Pagamentos:** cada salário recebido é um lançamento (toque no valor grande do
  Painel, ou aba Renda → ＋ Recebi). Renda do mês = soma dos pagamentos do mês.
- **Renda prevista** (mês corrente) = já recebido + os próximos pagamentos semanais
  até o fim do mês, com o mesmo valor do último.
- **Contas fixas** (aba Renda): valor e frequência. Por pagamento semanal o app separa
  semanal × 1, mensal × 12/52, a cada 2 meses × 6/52. **Livre na semana** = pagamento −
  separado; **gasto livre** = gastos dos 7 dias do pagamento fora das categorias ligadas
  às contas fixas.
- **Orçamento do grupo** = renda prevista × % do grupo (50/30/20).
- **Orçamento da categoria** = orçamento do grupo × fatia da categoria ÷ soma das
  fatias ativas do grupo; se a categoria está ligada a uma conta fixa, é o valor médio
  mensal dessa conta.
- **Sobra (prevista)** = renda prevista − todos os lançamentos do mês (inclusive o que
  foi para a poupança). "Guardado" mostra o total das categorias de Poupança.

## Testar no computador
```powershell
node dev-server.js
```
e abra <http://localhost:8090>.

## Mudanças
A cada mudança em `app.js` / `styles.css`, aumente o `?v=` em `index.html`, a
`APP_VERSION` em `app.js` e o `CACHE` / `SHELL` em `sw.js`.

## Avisos de contas (notificações)
- Edge Function **lembretes** (`supabase/functions/lembretes/index.ts`): cole o arquivo em
  Edge Functions → Deploy a new function → nome `lembretes`, e **desligue "Verify JWT"** em Settings.
  Não precisa de segredo: as chaves VAPID são criadas pela própria função em `push_config`
  (tabela que só o servidor lê).
- `005_push_reminders.sql` cria as tabelas e o pg_cron (07–12h UTC; a função só manda depois
  das 9h de Dublin): 3 dias antes, véspera, no dia e, se atrasar, uma vez por dia.
- Cada pessoa liga em **Ajustes → Avisos de contas**. No iPhone, só com o app na Tela de Início.
