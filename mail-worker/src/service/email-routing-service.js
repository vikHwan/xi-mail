import BizError from '../error/biz-error';

const API = 'https://api.cloudflare.com/client/v4';
const requestRules = new WeakMap();

function routingSettings(c) {
	if (c.req?.header?.('X-Z-Mail-Defer-Routes') === '1') return null;
	if (!c.env.EMAIL_ROUTING_TOKEN || !c.env.EMAIL_ROUTING_ZONES || !c.env.EMAIL_ROUTING_WORKER) return null;
	const zones = JSON.parse(c.env.EMAIL_ROUTING_ZONES);
	if (Object.keys(zones).length === 0) return null;
	return { zones, token: c.env.EMAIL_ROUTING_TOKEN, worker: c.env.EMAIL_ROUTING_WORKER };
}

function groupByZone(settings, emails) {
	const groups = new Map();
	for (const raw of emails) {
		const email = raw.toLowerCase();
		const zoneId = settings.zones[email.split('@').pop()];
		if (!zoneId) continue;
		if (!groups.has(zoneId)) groups.set(zoneId, new Set());
		groups.get(zoneId).add(email);
	}
	return groups;
}

async function cloudflare(c, settings, method, path, body) {
	const response = await fetch(API + path, {
		method,
		headers: {
			Authorization: 'Bearer ' + settings.token,
			'Content-Type': 'application/json',
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const payload = await response.json();
	if (!response.ok || !payload.success) {
		const code = payload.errors?.[0]?.code;
		throw new BizError(`Cloudflare 邮件路由同步失败${code ? `，错误码 ${code}` : ''}`, 502);
	}
	return payload;
}

async function listRules(c, settings, zoneId) {
	const rules = [];
	let page = 1;
	while (true) {
		const payload = await cloudflare(
			c, settings, 'GET',
			`/zones/${zoneId}/email/routing/rules?page=${page}&per_page=50`,
		);
		rules.push(...payload.result);
		if (page >= Math.max(1, payload.result_info?.total_pages || 1)) return rules;
		page++;
	}
}

async function cachedRules(c, settings, zoneId) {
	let byZone = requestRules.get(c);
	if (!byZone) {
		byZone = new Map();
		requestRules.set(c, byZone);
	}
	if (!byZone.has(zoneId)) byZone.set(zoneId, await listRules(c, settings, zoneId));
	return byZone.get(zoneId);
}

function literalEmail(rule) {
	return rule.matchers?.find(m => m.type === 'literal' && m.field === 'to')?.value?.toLowerCase() || '';
}

function ownsRule(rule, worker) {
	return rule.actions?.some(a => a.type === 'worker' && a.value?.length === 1 && a.value[0] === worker);
}

function rulePayload(email, worker, name) {
	return {
		enabled: true,
		name: name || `z-mail ${email}`,
		matchers: [{ type: 'literal', field: 'to', value: email }],
		actions: [{ type: 'worker', value: [worker] }],
	};
}

export async function ensureEmailRoutes(c, emails) {
	const settings = routingSettings(c);
	if (!settings) return;
	for (const [zoneId, targets] of groupByZone(settings, emails)) {
		const rules = await cachedRules(c, settings, zoneId);
		for (const email of targets) {
			const index = rules.findIndex(rule => literalEmail(rule) === email);
			if (index >= 0) {
				const rule = rules[index];
				if (!ownsRule(rule, settings.worker)) {
					throw new BizError(`${email} 已被其他邮件路由规则占用`, 409);
				}
				if (!rule.enabled) {
					const payload = await cloudflare(
						c, settings, 'PUT',
						`/zones/${zoneId}/email/routing/rules/${rule.id}`,
						rulePayload(email, settings.worker, rule.name),
					);
					rules[index] = payload.result;
				}
				continue;
			}
			const payload = await cloudflare(
				c, settings, 'POST',
				`/zones/${zoneId}/email/routing/rules`,
				rulePayload(email, settings.worker),
			);
			rules.push(payload.result);
		}
	}
}

export async function deleteEmailRoutes(c, emails) {
	const settings = routingSettings(c);
	if (!settings) return;
	for (const [zoneId, targets] of groupByZone(settings, emails)) {
		const rules = await cachedRules(c, settings, zoneId);
		for (const email of targets) {
			const index = rules.findIndex(rule => literalEmail(rule) === email && ownsRule(rule, settings.worker));
			if (index < 0) continue;
			await cloudflare(
				c, settings, 'DELETE',
				`/zones/${zoneId}/email/routing/rules/${rules[index].id}`,
			);
			rules.splice(index, 1);
		}
	}
}
