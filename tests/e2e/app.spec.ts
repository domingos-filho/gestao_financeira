import { expect, test, type Locator, type Page } from "@playwright/test";

const admin = { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! };
const viewer = { email: "avo@example.com", password: "senha de teste da avo" };

test.describe.configure({ mode: "serial" });

let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    // Queda de rede e 401 antes do login sao esperados; violacao de CSP e erro de codigo, nao.
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) problems.push(message.text());
  });
});
test.afterEach(() => expect(problems).toEqual([]));

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("E-mail").fill(who.email);
  await page.getByRole("textbox", { name: "Senha" }).fill(who.password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

async function launch(page: Page, description: string, digits: string, more?: (dialog: Locator) => Promise<void>) {
  await page.getByRole("button", { name: "Novo lançamento" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Valor", { exact: true }).fill(digits);
  await dialog.getByLabel("Descrição").fill(description);
  await more?.(dialog);
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();
}

test("mensagem igual para senha errada e pessoa inexistente", async ({ page }) => {
  await page.goto("/login");
  const messages: string[] = [];
  for (const email of [admin.email, "ninguem@example.com"]) {
    await page.getByLabel("E-mail").fill(email);
    await page.getByRole("textbox", { name: "Senha" }).fill("senha errada mesmo");
    await page.getByRole("button", { name: "Entrar" }).click();
    messages.push((await page.getByRole("alert").first().textContent()) ?? "");
    await expect(page.getByRole("button", { name: "Entrar" })).toBeEnabled();
  }
  expect(messages[0]).toBeTruthy();
  expect(messages[1]).toBe(messages[0]);
});

test("administrador cria carteira, lança e adiciona alguém que só consulta", async ({ page }) => {
  await login(page, admin);
  await page.getByRole("button", { name: "Nova carteira" }).click();
  await page.getByRole("dialog").getByLabel("Nome").fill("Casa");
  await page.getByRole("button", { name: "Criar carteira" }).click();
  await page.getByRole("link", { name: /Casa/ }).click();
  await expect(page.getByText("Nada lançado ainda")).toBeVisible();

  await launch(page, "Feira de sábado", "12345");
  await expect(page.getByText("Feira de sábado")).toBeVisible();
  await expect(page.getByText("−R$ 123,45").first()).toBeVisible();
  await expect(page.getByText("Tudo sincronizado").first()).toBeVisible();

  await page.goto("/users");
  await page.getByRole("button", { name: "Adicionar pessoa" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nome").fill("Avó Rosa");
  await dialog.getByLabel("E-mail").fill(viewer.email);
  await dialog.getByText("Só consulta").click();
  await dialog.getByRole("textbox", { name: "Senha inicial" }).fill(viewer.password);
  await dialog.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByText("Casa · só consulta")).toBeVisible();
});

test("conta fixa e parcelas aparecem na previsão, e a meta avisa", async ({ page }) => {
  await login(page, admin);
  await page.goto("/wallets");
  await page.getByRole("link", { name: /Casa/ }).click();
  await launch(page, "Aluguel", "150000", async (dialog) => {
    await dialog.getByText("Conta fixa").click();
    await expect(dialog.getByLabel("Pago em")).toBeHidden();
    await dialog.getByText("Já paguei").click();
    await dialog.getByRole("button", { name: "Contas da casa" }).click();
  });
  await launch(page, "Geladeira", "100000", async (dialog) => {
    await dialog.getByText("Parcelado").click();
    await dialog.getByLabel("Número de parcelas").fill("3");
    await expect(dialog.getByText("3 vezes de R$ 1.000,00. Total: R$ 3.000,00")).toBeVisible();
    await dialog.getByRole("button", { name: "Cartão de crédito" }).click();
    await dialog.getByText("Já paguei").click();
  });

  await page.getByRole("link", { name: "Próximos", exact: true }).first().click();
  await page.getByRole("group", { name: "Previsão por mês" }).getByRole("button").nth(1).click();
  await expect(page.getByText("Parcela 2 de 3")).toBeVisible();
  await expect(page.getByText("R$ 2.500,00", { exact: true })).toBeVisible();
  await expect(page.getByText("Faltam 2 de 3 parcelas")).toBeVisible();

  await page.getByRole("link", { name: "Metas", exact: true }).first().click();
  await page.getByRole("button", { name: "Criar a primeira meta" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Para qual gasto?").selectOption({ label: "Contas da casa" });
  await dialog.getByLabel(/Gastar no máximo/).fill("200000");
  await dialog.getByRole("button", { name: "Salvar meta" }).click();
  await expect(page.getByText("Restam R$ 500,00")).toBeVisible();
  await page.getByRole("link", { name: "Início", exact: true }).first().click();
  await launch(page, "Conserto do telhado", "60000", (form) => form.getByRole("button", { name: "Contas da casa" }).click());
  await expect(page.getByText("Contas da casa passou da meta.")).toBeVisible();
  await expect(page.getByText("Passou R$ 100,00")).toBeVisible();
  await expect(page.getByText("Tudo sincronizado").first()).toBeVisible();
});

test("a notificação chega vazia, busca o texto e não mostra valores", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["notifications"]);
  await login(page, admin);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const devtools = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) =>
    devtools.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId))
  );
  await devtools.send("ServiceWorker.enable");
  await devtools.send("ServiceWorker.deliverPushMessage", { origin: baseURL!, registrationId: await registration, data: "" });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body, data }) => ({ title, body, data })));
  await expect.poll(shown).toEqual([{ title: "UniConta", body: "Contas da casa passou da meta.", data: { url: expect.stringMatching(/^\/wallets\/.+\/goals$/) } }]);
});

test("troca de tema vale na hora, muda a barra do celular e continua depois de recarregar", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await login(page, admin);
  const look = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content]);
  await expect.poll(look).toEqual(["rgb(244, 245, 247)", "#F4F5F7"]);
  await page.getByRole("button", { name: "Usar tema escuro" }).first().click();
  await expect.poll(look).toEqual(["rgb(11, 13, 17)", "#0B0D11"]);
  await page.reload();
  await expect.poll(look).toEqual(["rgb(11, 13, 17)", "#0B0D11"]);
  await page.getByRole("button", { name: "Usar tema claro" }).first().click();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(look).toEqual(["rgb(11, 13, 17)", "#0B0D11"]);
});

test("quem só consulta vê os dados, mas não encontra botões de edição nem outras áreas", async ({ page }) => {
  await login(page, viewer);
  await expect(page.getByText("Feira de sábado")).toBeVisible();
  await expect(page.getByRole("button", { name: "Novo lançamento" })).toHaveCount(0);
  await page.goto("/users");
  await expect(page).toHaveURL(/\/wallets\//);
});

test("abre e lança sem internet, e envia quando ela volta", async ({ page, context }) => {
  await login(page, admin);
  await page.goto("/wallets");
  await page.getByRole("link", { name: /Casa/ }).click();
  await expect(page.getByText("Feira de sábado")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByText("Feira de sábado")).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Feira de sábado")).toBeVisible();
  await launch(page, "Pão sem internet", "850");
  await expect(page.getByText("Pão sem internet")).toBeVisible();
  await expect(page.getByText(/a enviar/).first()).toBeVisible();
  // Depois de recarregar sem rede o navegador pode dizer que esta online; o app nao pode dizer que enviou.
  await expect(page.getByText(/^(Sem internet|Não sincronizou)$/).first()).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText("Tudo sincronizado").first()).toBeVisible({ timeout: 15_000 });

  // A rede cai e volta com o app aberto: o envio acontece sozinho.
  await context.setOffline(true);
  await expect(page.getByText("Sem internet", { exact: true }).first()).toBeVisible();
  await launch(page, "Leite na queda", "720");
  await context.setOffline(false);
  await expect(page.getByText(/a enviar/)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText("Tudo sincronizado").first()).toBeVisible({ timeout: 15_000 });
  const saved = await page.evaluate(async () => {
    const id = location.pathname.split("/")[2];
    return (await fetch(`/api/sync/pull?walletId=${id}&sinceSeq=0`)).text();
  });
  expect(saved).toContain("Pão sem internet");
  expect(saved).toContain("Leite na queda");
});

test("mostra o que falta pagar, marca com um toque e desfaz", async ({ page }) => {
  await login(page, admin);
  await page.goto("/wallets");
  await page.getByRole("link", { name: /Casa/ }).click();
  await expect(page.getByText(/^Tudo pago em/)).toBeVisible();
  await launch(page, "Conta de luz", "18000", async (dialog) => {
    await expect(dialog.getByLabel("Pago em")).toBeVisible();
    await dialog.getByText("Falta pagar").click();
    await expect(dialog.getByLabel("Pago em")).toBeHidden();
  });
  await expect(page.getByText("Falta pagar R$ 180,00 até")).toBeVisible();
  await expect(page.getByText("Vence hoje", { exact: true })).toBeVisible();
  const pay = page.getByRole("button", { name: "Marcar Conta de luz como pago" }).first();
  await pay.click();
  await expect(page.getByText(/^Tudo pago em/)).toBeVisible();
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Falta pagar R$ 180,00 até")).toBeVisible();

  await page.getByRole("link", { name: "Lançamentos", exact: true }).first().click();
  await page.getByText("A pagar", { exact: true }).click();
  await expect(page.getByText("1 lançamento", { exact: true })).toBeVisible();
  await pay.click();
  await expect(page.getByText("Nada encontrado")).toBeVisible();
  await expect(page.getByText("Tudo sincronizado").first()).toBeVisible();
});

test("a lista de descrições se forma sozinha e cada item pode ser excluído", async ({ page }) => {
  await login(page, admin);
  await page.goto("/wallets");
  await page.getByRole("link", { name: /Casa/ }).click();
  const open = async () => {
    await page.getByRole("button", { name: "Novo lançamento" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Descrições já usadas" }).click();
  };
  const dialog = page.getByRole("dialog");
  const option = (name: string) => dialog.getByRole("button", { name, exact: true });
  await open();
  await expect(option("Aluguel")).toBeVisible();
  await dialog.getByLabel("Descrição", { exact: true }).fill("conserto");
  await expect(option("Aluguel")).toBeHidden();
  await option("Conserto do telhado").click();
  await expect(dialog.getByLabel("Descrição", { exact: true })).toHaveValue("Conserto do telhado");
  await expect(dialog.getByRole("button", { name: "Contas da casa" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Fechar" }).click();

  await open();
  await dialog.getByRole("button", { name: "Excluir Conserto do telhado da lista" }).click();
  await expect(option("Conserto do telhado")).toBeHidden();
  await expect(option("Aluguel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(option("Aluguel")).toBeHidden();
  await expect(dialog).toBeVisible();
  await page.getByRole("button", { name: "Fechar" }).click();
  await expect(page.getByText("Tudo sincronizado").first()).toBeVisible();
  // Excluir da lista nao mexe no que ja foi lancado, e usar de novo traz de volta.
  await expect(page.getByText("Conserto do telhado").first()).toBeVisible();
  await launch(page, "Conserto do telhado", "100");
  await open();
  await expect(option("Conserto do telhado")).toBeVisible();
});

test("a análise mostra para onde foi e abre os lançamentos da categoria", async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 720 });
  await login(page, admin);
  await page.goto("/wallets");
  await page.getByRole("link", { name: /Casa/ }).click();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  // Gasto marcado para depois de hoje fica fora da analise e da lista que ela abre.
  const now = new Date();
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const future = now.getDate() < lastDay;
  if (future) {
    await launch(page, "Fatura futura", "90000", async (dialog) => {
      await dialog.getByRole("button", { name: "Cartão de crédito" }).click();
      await dialog.getByLabel("Data", { exact: true }).fill(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${lastDay}`);
    });
  }
  await page.getByRole("link", { name: /Análise de gastos/ }).click();
  await expect(page.getByText(/^Gastos em .+, até hoje$/)).toBeVisible();
  await expect(page.getByText(/^Contas fixas e parcelas: \d+% dos gastos$/)).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole("link", { name: /^Cartão de crédito: R\$\s1\.000,00/ }).click();
  await expect(page.getByText("1 lançamento", { exact: true })).toBeVisible();
  await expect(page.getByText("Geladeira")).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole("button", { name: "Tirar o filtro Cartão de crédito" }).click();
  await expect(page.getByText("Aluguel")).toBeVisible();
  if (future) await expect(page.getByText("Fatura futura")).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole("link", { name: "Análise de gastos" }).click();
  await page.getByRole("button", { name: "Mês anterior" }).click();
  await expect(page.getByText("Nenhum gasto neste período")).toBeVisible();
});

test("sair apaga os dados do aparelho e a sessão deixa de valer", async ({ page, context }) => {
  await login(page, admin);
  const cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name.includes("session"))).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict" });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await context.addCookies(cookies);
  expect((await page.request.get("/api/wallets")).status()).toBe(401);
});
