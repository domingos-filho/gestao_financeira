import { api } from "./api";

export type NotificationState = "unsupported" | "install" | "denied" | "off" | "on";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia("(display-mode: standalone)").matches;

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function notificationState(): Promise<NotificationState> {
  // No iPhone a Apple so libera notificacoes para o app instalado na Tela de Inicio.
  if (isApplePhone() && !installed()) return "install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return Notification.permission === "granted" && (await currentSubscription()) ? "on" : "off";
}

const toBytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
const toText = (value: ArrayBuffer | null | undefined) => (value ? String.fromCharCode(...new Uint8Array(value)) : "");

async function subscribe() {
  const { publicKey } = await api<{ publicKey: string }>("/push/key");
  const key = toBytes(publicKey);
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  // O servidor pode ter trocado de chave; a inscricao antiga deixaria de receber.
  if (subscription && toText(subscription.options.applicationServerKey) !== toText(key.buffer)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api("/push/subscriptions", { method: "POST", body: { endpoint: subscription.endpoint } });
}

/** Chamar direto no toque do botao: o iPhone recusa o pedido fora de um gesto da pessoa. */
export async function enableNotifications(): Promise<NotificationState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  await subscribe();
  return "on";
}

export async function disableNotifications(): Promise<NotificationState> {
  const subscription = await currentSubscription();
  if (subscription) {
    await api("/push/subscriptions", { method: "DELETE", body: { endpoint: subscription.endpoint } });
    await subscription.unsubscribe();
  }
  return "off";
}

/** Cada login cria uma sessao nova; a inscricao deste aparelho precisa acompanha-la. */
export async function renewNotifications() {
  if (supported() && (await notificationState()) === "on") await subscribe();
}
