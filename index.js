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

const obtenerVolumenTop10 = (tradeData, isAscending = true) => {
  if (!tradeData || !tradeData.datos_agrupados) return "0";

  const prices = Object.keys(tradeData.datos_agrupados)
    .map(Number)
    .sort((a, b) => (isAscending ? a - b : b - a));

  const top10Prices = prices.slice(0, 10);

  const sumaTotal = top10Prices.reduce((acc, price) => {
    const rawKey = String(price);
    const key2Dec = price.toFixed(2);
    const key3Dec = price.toFixed(3);

    const info =
      tradeData.datos_agrupados[price] ||
      tradeData.datos_agrupados[rawKey] ||
      tradeData.datos_agrupados[key2Dec] ||
      tradeData.datos_agrupados[key3Dec];

    return acc + (info?.suma ?? 0);
  }, 0);

  return Math.round(sumaTotal).toLocaleString("es-BO");
};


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
  console.log("¡Bot conectado y listo para recibir mensajes de TODOS los chats!");
});

client.on("disconnected", (reason) => {
  console.warn("[ADVERTENCIA] El cliente se desconectó:", reason);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("[ERROR NO CAPTURADO] Razón:", reason);
});

client.on("message_create", async (msg) => {
  if (!msg.body) return;

  const textoMensaje = msg.body.trim().toLowerCase();

// Comandos válidos reconocidos por el bot
  const comandosValidos = [".precio", ".logout", ".bancos", ".binance", ".bybit", ".chelo"];

  const esComando = comandosValidos.some((cmd) => textoMensaje.startsWith(cmd));
  if (!esComando) return;

  let chat = null;
  let esGrupo = false;
  let nombreChat = "Privado / Desconocido";

  try {
    chat = await msg.getChat();
    if (chat) {
      esGrupo = chat.isGroup;
      nombreChat = esGrupo ? chat.name : "Privado";
    }
  } catch (err) {
    console.warn(
      "[ADVERTENCIA] No se pudo obtener la información completa del chat:",
      err.message
    );
  }

  console.log(
    `[LOG] Mensaje recibido | Tipo: ${nombreChat} | De: ${msg.from} | Texto: "${msg.body}"`
  );

  // --- COMANDO .logout ---
  if (textoMensaje === ".logout") {
    console.log("[LOG] Comando .logout ejecutado. Cerrando sesión...");

    try {
      await msg.reply("🔒 Cerrando sesión. Generando nuevo QR...");
      await client.logout();
    } catch (e) {
      console.error("Error al cerrar sesión:", e);
    }

    process.exit(0);
  }

  // --- COMANDO .precio ---
  if (textoMensaje === ".precio") {
    console.log(`[LOG] Procesando .precio para ${nombreChat}`);

    try {
      const apiUrl = process.env.TUGIRO_API_URL;
      const apiToken = process.env.TUGIRO_API_TOKEN;

      if (!apiUrl) {
        console.error(
          "[ERROR] La URL de la API não está configurada en el archivo .env"
        );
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
  }

  // --- COMANDO .bancos ---
  if (textoMensaje === ".bancos") {
    console.log(`[LOG] Procesando .bancos para ${nombreChat}`);

    try {
      const apiUrl =
        "https://apicollector-production.up.railway.app/fiat/ultimo";

      const response = await axios.get(apiUrl, { timeout: 10000 });
      const data = response.data;

      if (!data || !data.fuentes) {
        await msg.reply("⚠ No se pudo obtener la información de los bancos.");
        return;
      }

      const rawTimestamp = data.timestamp.endsWith("Z")
        ? data.timestamp
        : `${data.timestamp}Z`;
      const fechaHora = new Date(rawTimestamp).toLocaleString("es-BO", {
        timeZone: "America/La_Paz",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });

      // Mapeo personalizado para estilizar los nombres que terminan en _USD o _USDT
      const nombresPersonalizados = {
        BISA_USD: "BISA",
        BISA_USDT: "BISA USDT",
        BCP_USD: "BCP",
        BCP_USDT: "BCP USDT",
      };

      // Identificadores que pertenecen a la sección USDT
      const clavesUsdt = ["BISA_USDT", "BCP_USDT"];
      const ANCHO_NOMBRE = 9;

      const fuentesUsd = [];
      const fuentesUsdt = [];

      for (const [entidad, valores] of Object.entries(data.fuentes)) {
        const valCompra = valores.compra !== undefined ? valores.compra : null;
        const valVenta = valores.venta !== undefined ? valores.venta : null;

        const compraStr =
          valCompra !== null ? valCompra.toFixed(2).padStart(6, " ") : "   N/A";
        const ventaStr =
          valVenta !== null ? valVenta.toFixed(2).padStart(6, " ") : "   N/A";

        // Limpiamos los sufijos _USD y _USDT si no están explícitamente en nombresPersonalizados
        const nombrePorDefecto = entidad.replace(/_USD$\vert{}_USDT$/, "").replace(/_/g, " ");
        const nombreMostrar =
          nombresPersonalizados[entidad] || nombrePorDefecto;
        const nombreAlineado = nombreMostrar.padEnd(ANCHO_NOMBRE, " ");

        const elemento = {
          entidad,
          valVenta,
          linea: `${nombreAlineado} ${compraStr} | ${ventaStr}`,
        };

        if (clavesUsdt.includes(entidad)) {
          fuentesUsdt.push(elemento);
        } else {
          fuentesUsd.push(elemento);
        }
      }

      const ordenarPorVenta = (a, b) => {
        if (a.valVenta === null) return 1;
        if (b.valVenta === null) return -1;
        return a.valVenta - b.valVenta;
      };

      fuentesUsd.sort(ordenarPorVenta);
      fuentesUsdt.sort(ordenarPorVenta);

      const lineasUsd = fuentesUsd.map((f) => f.linea);
      const lineasUsdt = fuentesUsdt.map((f) => f.linea);

      const encabezadoTabla = `${" ".repeat(ANCHO_NOMBRE)} Compra |  Venta`;

      const tablaMonospaciada = [
        "-----------USD-----------",
        encabezadoTabla,
        ...lineasUsd,
        "----------USDT-----------",
        ...lineasUsdt,
      ].join("\n");

      const respuestaBancos = `🏦 *COTIZACIONES DE BANCOS Y FUENTES*
📅 *Última actualización:* ${fechaHora} (GMT-4)

\`\`\`
${tablaMonospaciada}
\`\`\`

💡 _Valores obtenidos de las páginas web de los bancos, se actualiza cada 15 mins_`;

      await msg.reply(respuestaBancos);
      console.log("[LOG] Respuesta de .bancos enviada con éxito.");
    } catch (error) {
      console.error("[ERROR] Error en .bancos:", error.message);
      await msg.reply("❌ Error al consultar el tipo de cambio de los bancos.");
    }
  }

  if (textoMensaje === ".binance") {
    console.log(`[LOG] Procesando .binance para ${nombreChat}`);

    try {
      const start = Date.now();
      const apiUrl = process.env.BINANCE_P2P_API_URL || "URL_DE_TU_API_BINANCE";

      const response = await axios.get(apiUrl, { timeout: 10000 });
      console.log(
        `[LOG] API Binance respondió en ${Date.now() - start}ms con status: ${response.status}`
      );

      const data = response.data;

      if (!data || !data.resultados) {
        console.error('[ERROR] La API Binance no devolvió "resultados":', data);
        await msg.reply("⚠️️ No se pudieron obtener los datos de la API.");
        return;
      }

      const buyData = data.resultados.find((r) => r.trade_type === "BUY");
      const sellData = data.resultados.find((r) => r.trade_type === "SELL");

      const formatPrices = (tradeData, isAscending = true, icon = "🟢") => {
        if (!tradeData || !tradeData.datos_agrupados) return "N/A";

        const prices = Object.keys(tradeData.datos_agrupados)
          .map(Number)
          .sort((a, b) => (isAscending ? a - b : b - a));

        const topPrices = prices.slice(0, 9);

        const maxSuma = Math.max(
          ...topPrices.map((price) => {
            const key = price.toFixed(2);
            const info =
              tradeData.datos_agrupados[price] ||
              tradeData.datos_agrupados[key];
            return info?.suma ?? 0;
          }),
          1
        );

        const maxBarLength = 12;

        return topPrices
          .map((price) => {
            const key = price.toFixed(2);
            const info =
              tradeData.datos_agrupados[price] ||
              tradeData.datos_agrupados[key];

            const conteo = info?.conteo ?? 0;
            const sumaVal = info?.suma ?? 0;
            const sumaFormatted = Math.round(sumaVal).toLocaleString("es-BO");

            const barLength = Math.round((sumaVal / maxSuma) * maxBarLength);
            const progressBar = "█".repeat(barLength);

            const lineData = `${icon} ${key} | 👤 x${conteo} | 💰 ${sumaFormatted} |`;

            return `${lineData}\n${progressBar || " "}`;
          })
          .join("\n");
      };

      const buyFormatted = formatPrices(buyData, true, "🟢");
      const sellFormatted = formatPrices(sellData, false, "🔴");

      const volBuy = obtenerVolumenTop10(buyData, true);
      const volSell = obtenerVolumenTop10(sellData, false);

      const respuesta = `📊 *Orderbook Binance P2P USDT(BOB)*

🟢 *Anuncios Compra*
_Volumen ${volBuy} USDT_
${buyFormatted}

🔴 *Anuncios Venta*
_Volumen ${volSell} USDT_
${sellFormatted}`;

      console.log("[LOG] Enviando respuesta .binance...");
      await msg.reply(respuesta);
      console.log("[LOG] Respuesta .binance enviada con éxito.");
    } catch (error) {
      console.error("[ERROR] Error en .binance:", error.message);
      try {
        await msg.reply("❌ Error al consultar la API de P2P Binance.");
      } catch (e) {
        console.error("Error al responder mensaje de fallo:", e);
      }
    }
  }

  // --- COMANDO .bybit ---
  if (textoMensaje === ".bybit") {
    console.log(`[LOG] Procesando .bybit para ${nombreChat}`);

    try {
      const start = Date.now();
      const apiUrl = process.env.BYBIT_P2P_API_URL || "URL_DE_TU_API_BYBIT";

      const response = await axios.get(apiUrl, { timeout: 10000 });
      console.log(
        `[LOG] API Bybit respondió en ${Date.now() - start}ms con status: ${response.status}`
      );

      const data = response.data;

      if (!data || !data.resultados) {
        console.error('[ERROR] La API Bybit no devolvió "resultados":', data);
        await msg.reply("⚠️ No se pudieron obtener los datos de la API de Bybit.");
        return;
      }

      const buyData = data.resultados.find((r) => r.trade_type === "BUY");
      const sellData = data.resultados.find((r) => r.trade_type === "SELL");

      const formatPricesBybit = (tradeData, isAscending = true, icon = "🟢") => {
        if (!tradeData || !tradeData.datos_agrupados) return "N/A";

        const prices = Object.keys(tradeData.datos_agrupados)
          .map(Number)
          .sort((a, b) => (isAscending ? a - b : b - a));

        const topPrices = prices.slice(0, 9);

        const maxSuma = Math.max(
          ...topPrices.map((price) => {
            const rawKey = String(price);
            const key3Dec = price.toFixed(3);
            const info =
              tradeData.datos_agrupados[rawKey] ||
              tradeData.datos_agrupados[key3Dec];
            return info?.suma ?? 0;
          }),
          1
        );

        const maxBarLength = 12;

        return topPrices
          .map((price) => {
            const rawKey = String(price);
            const key3Dec = price.toFixed(3);
            
            const info =
              tradeData.datos_agrupados[rawKey] ||
              tradeData.datos_agrupados[key3Dec];

            const conteo = info?.conteo ?? 0;
            const sumaVal = info?.suma ?? 0;
            const sumaFormatted = Math.round(sumaVal).toLocaleString("es-BO");

            const barLength = Math.round((sumaVal / maxSuma) * maxBarLength);
            const progressBar = "█".repeat(barLength);

            const lineData = `${icon} ${key3Dec} | 👤 x${conteo} | 💰 ${sumaFormatted} |`;

            return `${lineData}\n${progressBar || " "}`;
          })
          .join("\n");
      };

      const buyFormatted = formatPricesBybit(buyData, true, "🟢");
      const sellFormatted = formatPricesBybit(sellData, false, "🔴");

      const volBuy = obtenerVolumenTop10(buyData, true);
      const volSell = obtenerVolumenTop10(sellData, false);

      const respuesta = `📊 *Orderbook Bybit P2P USDT(BOB)*

🟢 *Anuncios Compra*
_Volumen ${volBuy} USDT_
${buyFormatted}

🔴 *Anuncios Venta*
_Volumen ${volSell} USDT_
${sellFormatted}`;

      console.log("[LOG] Enviando respuesta .bybit...");
      await msg.reply(respuesta);
      console.log("[LOG] Respuesta .bybit enviada con éxito.");
    } catch (error) {
      console.error("[ERROR] Error en .bybit:", error.message);
      try {
        await msg.reply("❌ Error al consultar la API de P2P Bybit.");
      } catch (e) {
        console.error("Error al responder mensaje de fallo:", e);
      }
    }
  }
  if (textoMensaje === ".chelo") {
    console.log(`[LOG] Procesando .chelo para ${nombreChat}`);
    try {
      await msg.reply("hola, si te llega este mensaje significa que el servicio esta activo");
      console.log("[LOG] Respuesta de .chelo enviada con éxito.");
    } catch (error) {
      console.error("[ERROR] Error en .chelo:", error.message);
    }
  }
});

client.initialize();