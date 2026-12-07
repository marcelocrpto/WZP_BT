require("dotenv").config();

const { Client, LocalAuth } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const axios = require("axios");

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

client.on("qr", (qr) => {
  console.log("[LOG] Código QR generado. Escanéalo con WhatsApp:");
  qrcode.generate(qr, { small: true });
});

client.on("authenticated", () => {
  console.log("[LOG] Sesión autenticada correctamente.");
});

client.on("auth_failure", (msg) => {
  console.error("[ERROR] Fallo en la autenticación:", msg);
});

client.on("ready", () => {
  console.log("¡Bot conectado y listo para responder cotizaciones!");
});

client.on("disconnected", (reason) => {
  console.warn("[ADVERTENCIA] El cliente se desconectó:", reason);
});

process.on("unhandledRejection", (reason) => {
  console.error("[ERROR NO CAPTURADO] Razón:", reason);
});

client.on("message_create", async (msg) => {
  if (!msg.body) return;

  const textoMensaje = msg.body.trim().toLowerCase();
  if (textoMensaje !== ".precio") return;

  let nombreChat = "Privado / Desconocido";
  try {
    const chat = await msg.getChat();
    if (chat) {
      nombreChat = chat.isGroup ? chat.name : "Privado";
    }
  } catch (err) {
    console.warn("[ADVERTENCIA] No se pudo obtener el chat:", err.message);
  }

  console.log(`[LOG] Procesando .precio para ${nombreChat}`);

  try {
    const apiUrl = process.env.TUGIRO_API_URL;
    const apiToken = process.env.TUGIRO_API_TOKEN;

    if (!apiUrl) {
      console.error("[ERROR] Falta TUGIRO_API_URL en el archivo .env");
      await msg.reply("⚠️ Error de configuración en el servidor.");
      return;
    }

    const response = await axios.get(apiUrl, {
      headers: {
        Authorization: `Bearer ${apiToken}`,
      },
      timeout: 10000,
    });

    const data = response.data;

    if (!data || !data.rates || !data.cities) {
      await msg.reply("⚠️ No se pudieron obtener las tasas de la API.");
      return;
    }

    const tcActual = data.rates.bobPerUsd
      ? data.rates.bobPerUsd.toFixed(2)
      : "N/A";

    const ciudadAbrev = {
      "Santa Cruz": "SCZ",
      "La Paz": "LP",
      Cochabamba: "CBBA",
    };

    const comisionesText = data.cities
      .map((item) => {
        const nombre = ciudadAbrev[item.city] || item.city;
        return `Comisión ${nombre}: ${item.usdCommissionPercent}%`;
      })
      .join("\n");

    const respuestaCot = `💵 *TC PARA GIRAR EN BOB:* ${tcActual}

(Válido por los próximos 5 minutos)

📍*COMISIONES EN USD FÍSICOS*

${comisionesText}

📊 *Precios negociables según el volumen.*

Recuerda usar el comando .precio para obtener la cotización actual en segundos, en cualquier momento del día.

🤝 Comunícate con tu asesor para realizar tu giro.`;

    await msg.reply(respuestaCot);
    console.log("[LOG] Respuesta de .precio enviada con éxito.");
  } catch (error) {
    console.error("[ERROR] Error en .precio:", error.message);
    await msg.reply("❌ Error al consultar la API de TuGiroBolivia.");
  }
});

client.initialize();