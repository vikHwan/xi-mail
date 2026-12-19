import { afterEach, describe, expect, it, vi } from 'vitest';
import accountService from '../../src/service/account-service';
import cryptoUtils from '../../src/utils/crypto-utils';
import { deleteEmailRoutes, ensureEmailRoutes } from '../../src/service/email-routing-service';
import roleService from '../../src/service/role-service';
import settingService from '../../src/service/setting-service';
import userService from '../../src/service/user-service';

const zoneId = '023e105f4ecef8ad9ca31a8372d0c353';
const baseEnv = {
	EMAIL_ROUTING_TOKEN: 'routing-token',
	EMAIL_ROUTING_ZONES: JSON.stringify({ 'mail.example.com': zoneId }),
	EMAIL_ROUTING_WORKER: 'xi-mail',
};
const rule = (email, worker = 'xi-mail', enabled = true, id = 'rule-1') => ({
	id,
	enabled,
	name: `z-mail ${email}`,
	matchers: [{ type: 'literal', field: 'to', value: email }],
	actions: [{ type: 'worker', value: [worker] }],
});
const response = result => Response.json({ success: true, result, result_info: { total_pages: 1 } });

afterEach(() => vi.restoreAllMocks());

describe('Cloudflare Email Routing literal rules', () => {
	it('is a no-op when the instance does not manage routing subdomains', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch');
		await ensureEmailRoutes({ env: {} }, ['user@mail.example.com']);
		await deleteEmailRoutes({ env: { EMAIL_ROUTING_ZONES: '{}' } }, ['user@mail.example.com']);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('defers rule sync during deployment-managed batch initialization', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch');
		await ensureEmailRoutes(
			{ env: baseEnv, req: { header: () => '1' } },
			['user@mail.example.com'],
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('creates missing literal rules and enables a disabled rule owned by this Worker', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			response([rule('existing@mail.example.com', 'xi-mail', false, 'rule-old')]),
		).mockResolvedValueOnce(response(rule('existing@mail.example.com', 'xi-mail', true, 'rule-old')))
			.mockResolvedValueOnce(response(rule('new@mail.example.com', 'xi-mail', true, 'rule-new')));
		const c = { env: baseEnv };

		await ensureEmailRoutes(c, ['existing@mail.example.com', 'new@mail.example.com']);

		expect(fetchMock).toHaveBeenCalledTimes(3);
		expect(fetchMock.mock.calls[0][0]).toBe(
			`https://api.cloudflare.com/client/v4/zones/${zoneId}/email/routing/rules?page=1&per_page=50`,
		);
		expect(fetchMock.mock.calls[1][1].method).toBe('PUT');
		expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({
			enabled: true,
			matchers: [{ type: 'literal', field: 'to', value: 'new@mail.example.com' }],
			actions: [{ type: 'worker', value: ['xi-mail'] }],
		});
	});

	it('does not overwrite a literal rule owned by another Worker', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			response([rule('taken@mail.example.com', 'other-worker')]),
		);
		await expect(ensureEmailRoutes({ env: baseEnv }, ['taken@mail.example.com']))
			.rejects.toMatchObject({ code: 409 });
	});

	it('deletes only rules owned by this Worker', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(response([
				rule('own@mail.example.com', 'xi-mail', true, 'own-rule'),
				rule('other@mail.example.com', 'other-worker', true, 'other-rule'),
			]))
			.mockResolvedValueOnce(response(rule('own@mail.example.com')));

		await deleteEmailRoutes({ env: baseEnv }, ['own@mail.example.com', 'other@mail.example.com']);

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[1][0]).toContain('/email/routing/rules/own-rule');
		expect(fetchMock.mock.calls[1][1].method).toBe('DELETE');
	});

	it('creates the routing rule before inserting a user from the admin UI', async () => {
		const c = { env: { ...baseEnv, admin: 'admin@example.com' } };
		vi.spyOn(settingService, 'query').mockResolvedValue({
			domainList: ['@mail.example.com'],
		});
		vi.spyOn(accountService, 'selectByEmailIncludeDel').mockResolvedValue(undefined);
		vi.spyOn(roleService, 'selectById').mockResolvedValue({ roleId: 1 });
		vi.spyOn(cryptoUtils, 'hashPassword').mockResolvedValue({ salt: 'salt', hash: 'hash' });
		const insert = vi.spyOn(userService, 'insert').mockResolvedValue(7);
		vi.spyOn(userService, 'updateUserInfo').mockResolvedValue(undefined);
		const accountInsert = vi.spyOn(accountService, 'insert').mockResolvedValue(undefined);
		const fetchMock = vi.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(response([]))
			.mockResolvedValueOnce(response(rule('new@mail.example.com')));

		await userService.add(c, {
			email: 'new@mail.example.com',
			type: 1,
			password: 'Strong-Password1!',
		});

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.invocationCallOrder[1]).toBeLessThan(insert.mock.invocationCallOrder[0]);
		expect(insert).toHaveBeenCalledOnce();
		expect(accountInsert).toHaveBeenCalledOnce();
	});
});
