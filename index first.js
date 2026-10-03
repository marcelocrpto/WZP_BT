const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const axios = require('axios');

const API_URL = 'https://apicollector-production.up.railway.app/p2p/binance';

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
});

client.on('qr', (qr) => {
    console.log('[LOG] Código QR generado. Escanéalo con WhatsApp:');
    qrcode.generate(qr, { small: true });
});

client.on('authenticated', () => {
    console.log('[LOG] Sesión autenticada correctamente.');
});

client.on('auth_failure', (msg) => {
    console.error('[ERROR] Fallo en la autenticación:', msg);
});

client.on('ready', () => {
    console.log('¡Bot conectado y listo para recibir mensajes de TODOS los chats!');
});

client.on('disconnected', (reason) => {
    console.warn('[ADVERTENCIA] El cliente se desconectó:', reason);
});

// Manejador de promesas no capturadas para evitar que el bot se caiga
process.on('unhandledRejection', (reason, promise) => {
    console.error('[ERROR NO CAPTURADO] Razon:', reason);
});

client.on('message_create', async (msg) => {
    // Si el mensaje no tiene texto o está vacío, ignorar
    if (!msg.body) return;

    // Normalizar el texto del mensaje a minúsculas
    const textoMensaje = msg.body.trim().toLowerCase();

    // 1. Lista de comandos válidos (agrega aquí nuevos comandos en el futuro)
    const comandosValidos = ['.precio', '.cotizar', '.cot', '.logout'];

    // 2. Verificar si el mensaje coincide o empieza con alguno de los comandos
    const esComando = comandosValidos.some(cmd => textoMensaje.startsWith(cmd));

    // Si no es un comando reconocido, omitir
    if (!esComando) return;

    // Obtener chat de forma segura sin romper el proceso si Puppeteer falla
    let chat = null;
    let esGrupo = false;
    let nombreChat = 'Privado / Desconocido';

    try {
        chat = await msg.getChat();
        if (chat) {
            esGrupo = chat.isGroup;
            nombreChat = esGrupo ? chat.name : 'Privado';
        }
    } catch (err) {
        console.warn('[ADVERTENCIA] No se pudo obtener la información completa del chat:', err.message);
    }

    // Solo se imprimirá en consola si pasó el filtro de comandos válidos
    console.log(`[LOG] Mensaje recibido | Tipo: ${nombreChat} | De: ${msg.from} | Texto: "${msg.body}"`);

    // Comando para cerrar sesión si necesitas escanear QR de nuevo
    if (textoMensaje === '.logout') {
        console.log('[LOG] Comando .logout ejecutado. Cerrando sesión...');
        try {
            await msg.reply('🔒 Cerrando sesión. Generando nuevo QR...');
            await client.logout();
        } catch (e) {
            console.error('Error al cerrar sesión:', e);
        }
        process.exit(0);
    }

    if (textoMensaje === '.precio') {
        console.log(`[LOG] Procesando .precio para ${nombreChat}`);

        try {
            const start = Date.now();
            const response = await axios.get(API_URL, { timeout: 10000 });
            console.log(`[LOG] API respondió en ${Date.now() - start}ms con status: ${response.status}`);

            const data = response.data;

            if (!data || !data.resultados) {
                console.error('[ERROR] La API no devolvió "resultados":', data);
                await msg.reply('⚠️ No se pudieron obtener los datos de la API.');
                return;
            }

            const buyData = data.resultados.find(r => r.trade_type === 'BUY');
            const sellData = data.resultados.find(r => r.trade_type === 'SELL');

            const formatPrices = (tradeData, isAscending = true, icon = '🟢') => {
                if (!tradeData || !tradeData.datos_agrupados) return 'N/A';

                const prices = Object.keys(tradeData.datos_agrupados)
                    .map(Number)
                    .sort((a, b) => isAscending ? a - b : b - a);

                const topPrices = prices.slice(0, 9);

                const maxSuma = Math.max(
                    ...topPrices.map(price => {
                        const key = price.toFixed(2);
                        const info = tradeData.datos_agrupados[price] || tradeData.datos_agrupados[key];
                        return info?.suma ?? 0;
                    }),
                    1
                );

                const maxBarLength = 12;

                return topPrices.map(price => {
                    const key = price.toFixed(2);
                    const info = tradeData.datos_agrupados[price] || tradeData.datos_agrupados[key];

                    const conteo = info?.conteo ?? 0;
                    const sumaVal = info?.suma ?? 0;
                    const sumaFormatted = Math.round(sumaVal).toLocaleString('es-BO');

                    const barLength = Math.round((sumaVal / maxSuma) * maxBarLength);
                    const progressBar = '█'.repeat(barLength);

                    const lineData = `${icon} ${key} | 👤 x${conteo} | 💰 ${sumaFormatted} |`;

                    return progressBar ? `${lineData}\n${progressBar}` : lineData;
                }).join('\n');
            };

            const buyFormatted = formatPrices(buyData, true, '🟢');
            const sellFormatted = formatPrices(sellData, false, '🔴');

            const volBuy = buyData?.vol_total ? Math.round(buyData.vol_total).toLocaleString('es-BO') : 0;
            const volSell = sellData?.vol_total ? Math.round(sellData.vol_total).toLocaleString('es-BO') : 0;

            const respuesta = 
`📊 *Orderbook Binance P2P USDT(BOB)*

🟢 *Anuncios Compra*
_Volumen ${volBuy} USDT_
${buyFormatted}

🔴 *Anuncios Venta*
_Volumen ${volSell} USDT_
${sellFormatted}`;

            console.log('[LOG] Enviando respuesta...');
            await msg.reply(respuesta);
            console.log('[LOG] Respuesta enviada con éxito.');

        } catch (error) {
            console.error('[ERROR] Error durante la ejecución:', error.message);
            try {
                await msg.reply('❌ Error al consultar la API de P2P Binance.');
            } catch (e) {
                console.error('Error al responder mensaje de fallo:', e);
            }
        }
    }

    if (textoMensaje === '.cotizar') {
        try {
            const response = await axios.get(API_URL, { timeout: 10000 });
            const data = response.data;

            if (!data || !data.resultados) {
                await msg.reply('⚠️ No se pudieron obtener los datos de la API.');
                return;
            }

            const buyData = data.resultados.find(r => r.trade_type === 'BUY');
            const sellData = data.resultados.find(r => r.trade_type === 'SELL');

            const calcularPromedioSimple = (tradeData, isBuy) => {
                if (!tradeData || !tradeData.datos_agrupados) return null;

                const todosLosPrecios = Object.keys(tradeData.datos_agrupados).map(Number);
                const prices = todosLosPrecios.sort((a, b) => isBuy ? a - b : b - a);

                const top5Prices = prices.slice(0, 5);
                if (top5Prices.length === 0) return null;

                const sumaPrecios = top5Prices.reduce((acc, price) => acc + price, 0);
                return sumaPrecios / top5Prices.length;
            };

            console.log('--- INICIO CÁLCULO COTIZAR ---');
            const promBuy = calcularPromedioSimple(buyData, true);
            const promSell = calcularPromedioSimple(sellData, false);

            if (promBuy === null || promSell === null) {
                await msg.reply('⚠️ Datos insuficientes para generar la cotización.');
                return;
            }

            const cotizacionCompra = (promBuy + 0.10).toFixed(2);
            const cotizacionVenta = (promSell - 0.10).toFixed(2);

            console.log(`[DEBUG FINAL] Compra: ${promBuy} + 0.10 = ${cotizacionCompra}`);
            console.log(`[DEBUG FINAL] Venta: ${promSell} - 0.10 = ${cotizacionVenta}`);
            console.log('--- FIN CÁLCULO COTIZAR ---');

            const respuestaCotizacion = 
`💵 *Cotización USDT (BOB)*

🟢 *Compra:* ${cotizacionCompra} BOB
🔴 *Venta:* ${cotizacionVenta} BOB

⏱️ *Nota:* Esta cotización tiene una duración de *30 minutos*.`;

            await msg.reply(respuestaCotizacion);
            console.log('[LOG] Cotización enviada con éxito.');

        } catch (error) {
            console.error('[ERROR] Error en .cotizar:', error.message);
            await msg.reply('❌ Error al procesar la cotización.');
        }
    }

    if (textoMensaje === '.cot') {
        console.log(`[LOG] Procesando .cot para ${nombreChat}`);

        try {
            const TUGIRO_API_URL = 'https://clientes.tugirobolivia.com/api/public/rates';
            const response = await axios.get(TUGIRO_API_URL, { timeout: 10000 });
            const data = response.data;

            if (!data || !data.rates || !data.cities) {
                await msg.reply('⚠️ No se pudieron obtener las tasas de la API.');
                return;
            }

            const tcActual = data.rates.bobPerUsd ? data.rates.bobPerUsd.toFixed(2) : 'N/A';

            const ciudadAbrev = {
                'Santa Cruz': 'SCZ',
                'La Paz': 'LP',
                'Cochabamba': 'CBBA'
            };

            const comisionesText = data.cities.map(item => {
                const nombre = ciudadAbrev[item.city] || item.city;
                return `Comisión ${nombre}: ${item.usdCommissionPercent}%`;
            }).join('\n');

            const respuestaCot = 
`💵 *TC ACTUAL PARA GIRAR:* ${tcActual}

${comisionesText}

También puedes visitar nuestra pagina www.tugirobolivia.com`;

            await msg.reply(respuestaCot);
            console.log('[LOG] Respuesta de .cot enviada con éxito.');

        } catch (error) {
            console.error('[ERROR] Error en .cot:', error.message);
            await msg.reply('❌ Error al consultar la API de TuGiroBolivia.');
        }
    }
});

client.initialize();