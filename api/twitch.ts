import type { Telegraf } from "telegraf";
import type { AppConfig } from "../src/config.js";
import { describeError, describeTelegramFailure } from "../src/errors.js";
import { jsonError } from "../src/http.js";

export const config = { runtime: "nodejs", maxDuration: 10 };

type Notification = {
	subscription?: { type?: string; status?: string };
	event?: {
		broadcaster_user_id?: string;
		broadcaster_user_name?: string;
		broadcaster_user_login?: string;
	};
};

async function load(): Promise<{
	appConfig: AppConfig;
	bot: Telegraf;
	twitch: typeof import("../src/twitch.js");
	share: typeof import("../src/share.js");
	assets: typeof import("../src/assets.js");
	discord: typeof import("../src/discord.js");
}> {
	const [configModule, botModule, twitch, share, assets, discord] =
		await Promise.all([
			import("../src/config.js"),
			import("../src/telegram.js"),
			import("../src/twitch.js"),
			import("../src/share.js"),
			import("../src/assets.js"),
			import("../src/discord.js"),
		]);
	return {
		appConfig: configModule.getConfig(),
		bot: botModule.getBot(),
		twitch,
		share,
		assets,
		discord,
	};
}

const PUBLISH_TIMEOUT_MS = 8000;

function withTimeout<T>(
	promise: Promise<T>,
	ms: number,
	label: string,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			reject(new Error(`${label} timed out after ${ms}ms`));
		}, ms);
	});
	return Promise.race([promise, timeout]).finally(() => {
		if (timer) clearTimeout(timer);
	});
}

export async function POST(request: Request): Promise<Response> {
	let appConfig: AppConfig;
	let bot: Telegraf;
	let twitch: Awaited<ReturnType<typeof load>>["twitch"];
	let share: Awaited<ReturnType<typeof load>>["share"];
	let assets: Awaited<ReturnType<typeof load>>["assets"];
	let discord: Awaited<ReturnType<typeof load>>["discord"];
	try {
		({ appConfig, bot, twitch, share, assets, discord } = await load());
	} catch (err) {
		return jsonError(err);
	}

	const notify = (text: string) => share.notifyAdmins(bot.telegram, text);

	const rawBody = await request.text();
	const messageType = request.headers.get("twitch-eventsub-message-type") ?? "";
	const messageId = request.headers.get("twitch-eventsub-message-id") ?? "";

	if (messageType === "webhook_callback_verification") {
		const parsed = JSON.parse(rawBody) as { challenge?: string };
		if (typeof parsed.challenge !== "string") {
			return new Response("bad request", { status: 400 });
		}
		console.log("EventSub challenge ok:", messageId);
		await notify(`✅ Twitch подтвердил подписку (challenge ${messageId})`);
		return new Response(parsed.challenge, {
			status: 200,
			headers: {
				"Content-Type": "text/plain",
				"Content-Length": String(Buffer.byteLength(parsed.challenge)),
			},
		});
	}

	const timestamp =
		request.headers.get("twitch-eventsub-message-timestamp") ?? "";
	const signature =
		request.headers.get("twitch-eventsub-message-signature") ?? "";
	if (
		!twitch.verifyEventSubSignature(messageId, timestamp, signature, rawBody)
	) {
		console.warn("EventSub bad signature:", messageId);
		await notify(
			`⚠️ EventSub: подпись не сошлась (id ${messageId}). Проверь EVENTSUB_SECRET на Vercel.`,
		);
		return new Response("bad signature", { status: 403 });
	}

	if (messageType === "revocation") {
		console.warn("EventSub revocation:", rawBody);
		await notify(`🚫 Twitch отозвал подписку:\n${rawBody.slice(0, 1200)}`);
		return new Response(null, { status: 204 });
	}

	if (messageType !== "notification") {
		return new Response(null, { status: 204 });
	}

	const notification = JSON.parse(rawBody) as Notification;
	if (notification.subscription?.type !== "stream.online") {
		console.log(
			"EventSub notification skipped:",
			notification.subscription?.type,
		);
		return new Response(null, { status: 204 });
	}

	const retry = request.headers.get("twitch-eventsub-message-retry") ?? "0";
	const event = notification.event ?? {};
	const channel =
		event.broadcaster_user_name ?? event.broadcaster_user_login ?? "стример";
	const context = {
		messageId,
		retry,
		broadcasterUserId: event.broadcaster_user_id ?? "?",
		channel,
	};
	console.log("stream.online received:", context);
	const deadline = Date.now() + 8500;
	const budget = (cap = PUBLISH_TIMEOUT_MS) =>
		Math.min(cap, Math.max(1000, deadline - Date.now()));

	try {
		await withTimeout(
			notify(
				`🟣 stream.online от ${channel} (id ${event.broadcaster_user_id ?? "?"}), message ${messageId}, retry ${retry}`,
			),
			budget(),
			"notifyAdmins stream.online received",
		);
		console.log("stream.online notifyAdmins received ok:", { messageId });
	} catch (err) {
		console.error("stream.online notifyAdmins received failed:", {
			...context,
			reason: describeError(err),
		});
	}

	try {
		console.log("stream.online fetch start:", context);
		const stream = await withTimeout(
			twitch
				.getApiClient()
				.streams.getStreamByUserId(event.broadcaster_user_id ?? ""),
			budget(),
			`Twitch getStreamByUserId ${event.broadcaster_user_id ?? "?"}`,
		);
		console.log("stream.online fetch ok:", {
			...context,
			title: stream?.title ?? "—",
			gameName: stream?.gameName ?? "—",
		});

		const text = share.renderTemplate(appConfig.templates.streamOnline, {
			channel,
			title: stream?.title ?? "—",
			gameName: stream?.gameName ?? "—",
			startedAt: stream?.startDate?.toISOString() ?? "—",
		});
		const image = await assets.randomStreamOnlineImage();
		const discordAttachments = image
			? [
					{
						data: image.data,
						filename: image.filename,
						contentType: image.contentType,
					},
				]
			: [];
		const telegramTarget = `канал ${appConfig.telegram.channelId}`;
		const imageBytes = image?.data.byteLength ?? 0;
		console.log("stream.online publish start:", {
			...context,
			telegramTarget,
			telegramMethod: image ? "sendPhoto" : "sendMessage",
			imageFilename: image?.filename ?? null,
			imageBytes,
			captionLength: text.length,
			discordConfigured: discord.discordWebhookConfigured("stream"),
		});

		const telegramLeg = async () => {
			console.log("stream.online telegram start:", {
				...context,
				telegramTarget,
				method: image ? "sendPhoto" : "sendMessage",
				imageBytes,
				captionLength: text.length,
			});
			try {
				const result = await withTimeout(
					share.postToChannel(bot.telegram, text, {
						withImage: true,
						image,
					}),
					budget(),
					`Telegram ${image ? "sendPhoto" : "sendMessage"} ${telegramTarget}`,
				);
				console.log("stream.online telegram ok:", {
					...context,
					telegramTarget,
					message_id: result.message_id,
				});
				return result;
			} catch (err) {
				console.error("stream.online telegram failed:", {
					...context,
					telegramTarget,
					method: image ? "sendPhoto" : "sendMessage",
					reason: describeTelegramFailure(err, telegramTarget),
				});
				throw err;
			}
		};

		const discordLeg = async () => {
			if (!discord.discordWebhookConfigured("stream")) {
				console.log("stream.online discord skipped:", {
					...context,
					reason: "not configured",
				});
				return { skipped: true as const };
			}
			console.log("stream.online discord start:", {
				...context,
				attachments: discordAttachments.length,
				contentLength: text.length,
			});
			try {
				const result = await withTimeout(
					discord.postToDiscord("stream", text, discordAttachments),
					budget(),
					"Discord postToDiscord stream",
				);
				console.log("stream.online discord ok:", context);
				return result;
			} catch (err) {
				console.error("stream.online discord failed:", {
					...context,
					reason: describeError(err),
				});
				throw err;
			}
		};

		const [telegramResult, discordResult] = await Promise.allSettled([
			telegramLeg(),
			discordLeg(),
		]);

		if (telegramResult.status === "fulfilled") {
			await withTimeout(
				notify(
					`✅ Пост в канал отправлен (message_id ${telegramResult.value.message_id})\n«${stream?.title ?? "—"}» / ${stream?.gameName ?? "—"}`,
				),
				budget(),
				"notifyAdmins telegram ok",
			).catch((err) => {
				console.error("stream.online notifyAdmins telegram ok failed:", {
					...context,
					reason: describeError(err),
				});
			});
		} else {
			await withTimeout(
				notify(
					`❌ Пост о стриме не опубликован в Telegram.\n\n${describeTelegramFailure(telegramResult.reason, telegramTarget)}`,
				),
				budget(),
				"notifyAdmins telegram fail",
			).catch((err) => {
				console.error("stream.online notifyAdmins telegram fail failed:", {
					...context,
					reason: describeError(err),
				});
			});
		}

		if (
			discord.discordWebhookConfigured("stream") &&
			discordResult.status === "rejected"
		) {
			await withTimeout(
				notify(
					`❌ Пост о стриме не опубликован в Discord.\n\n${describeError(discordResult.reason)}`,
				),
				budget(),
				"notifyAdmins discord fail",
			).catch((err) => {
				console.error("stream.online notifyAdmins discord fail failed:", {
					...context,
					reason: describeError(err),
				});
			});
		}
	} catch (err) {
		console.error("stream.online handler failed:", {
			...context,
			reason: describeError(err),
		});
		await withTimeout(
			notify(
				`❌ Не удалось обработать stream.online «${channel}».\n\n${describeError(err)}`,
			),
			budget(),
			"notifyAdmins handler failed",
		).catch((notifyErr) => {
			console.error("stream.online notifyAdmins handler failed:", {
				...context,
				reason: describeError(notifyErr),
			});
		});
	}

	return new Response(null, { status: 204 });
}
