import { afterEach, describe, expect, it, vi } from 'vitest';
import BizError from '../../src/error/biz-error';
import roleService from '../../src/service/role-service';
import userService from '../../src/service/user-service';
import { isStrongPassword } from '../../src/utils/password-policy';
import { parseUserImportCsv } from '../../src/utils/user-import';

afterEach(() => vi.restoreAllMocks());

describe('CSV user import parser', () => {
	it('handles BOM, CRLF, reordered columns, quoted commas and escaped quotes', () => {
		const rows = parseUserImportCsv(
			'\uFEFFrole,email,password\r\n"VIP, Team"," Alice@Example.COM ","Pass""word1!"\r\n\r\n',
		);
		expect(rows).toEqual([{
			row: 2,
			email: 'alice@example.com',
			password: 'Pass"word1!',
			role: 'VIP, Team',
		}]);
	});

	it('accepts blank optional password and role cells', () => {
		expect(parseUserImportCsv('email,password,role\nbob@example.com,,\n')).toEqual([
			{ row: 2, email: 'bob@example.com', password: '', role: '' },
		]);
	});

	it('rejects malformed or unsupported CSV input', () => {
		const cases = [
			['', 'CSV 文件不能为空'],
			['email,password,role\n"unclosed@example.com,x,\n', 'CSV 格式错误，请检查引号和逗号'],
			['user,password,role\na@example.com,x,\n', 'CSV 首行必须包含 email、password、role 三列，顺序可调整'],
			['email,password,role\n', 'CSV 中没有可导入的用户'],
			['email,password,role\na@example.com,x,role,extra\n', 'CSV 第 2 行的列数超过表头'],
		];
		for (const [csv, message] of cases) {
			expect(() => parseUserImportCsv(csv)).toThrow(message);
		}
	});

	it('enforces the 200 user and 256 KB limits', () => {
		const tooMany = 'email,password,role\n' + Array.from(
			{ length: 201 },
			(_, index) => `u${index}@example.com,,`,
		).join('\n');
		expect(() => parseUserImportCsv(tooMany)).toThrow('单次最多导入 200 个用户');
		const oversized = 'email,password,role\n' + 'a'.repeat(256 * 1024);
		expect(() => parseUserImportCsv(oversized)).toThrow('CSV 文件不能超过 256 KB');
	});
});

describe('Batch user creation', () => {
	const c = { env: { admin: 'admin@example.com' } };

	it('creates valid rows, generates passwords, and reports row failures independently', async () => {
		vi.spyOn(roleService, 'roleSelectUse').mockResolvedValue([
			{ roleId: 2, name: 'Default', isDefault: 1 },
			{ roleId: 3, name: 'VIP', isDefault: 0 },
		]);
		const calls = [];
		const add = vi.spyOn(userService, 'add').mockImplementation(async (_, params) => {
			calls.push(params);
			if (params.email === 'take@example.com') throw BizError.translated('isRegAccount', 400);
			if (!isStrongPassword(params.password)) throw BizError.translated('pwdWeak', 400);
		});
		const result = await userService.batchAdd(c, [
			'email,password,role',
			'Alice@Example.com,,Default',
			'vip@example.com,Strong-Pass1!,VIP',
			'weak@example.com,weak,',
			'take@example.com,,2',
			'alice@example.com,,Default',
			'norole@example.com,,Unknown',
		].join('\n'));

		expect(result.total).toBe(6);
		expect(result.created).toHaveLength(2);
		expect(result.created[0]).toMatchObject({ row: 2, email: 'alice@example.com', role: 'Default', generated: true });
		expect(isStrongPassword(result.created[0].password)).toBe(true);
		expect(result.created[1]).toEqual({ row: 3, email: 'vip@example.com', password: 'Strong-Pass1!', role: 'VIP', generated: false });
		expect(result.failed).toEqual([
			{ row: 4, email: 'weak@example.com', reason: '密码至少 8 位，需同时包含大写字母、小写字母、数字和特殊字符（如 . ! @ # 等），且不能包含空格' },
			{ row: 5, email: 'take@example.com', reason: '该邮箱已被注册' },
			{ row: 6, email: 'alice@example.com', reason: 'CSV 中存在重复邮箱' },
			{ row: 7, email: 'norole@example.com', reason: '权限身份不存在' },
		]);
		expect(calls).toEqual([
			{ email: 'alice@example.com', type: 2, password: result.created[0].password },
			{ email: 'vip@example.com', type: 3, password: 'Strong-Pass1!' },
			{ email: 'weak@example.com', type: 2, password: 'weak' },
			{ email: 'take@example.com', type: 2, password: expect.any(String) },
		]);
		expect(add).toHaveBeenCalledTimes(4);
	});

	it('requires a default role when the role column is blank', async () => {
		vi.spyOn(roleService, 'roleSelectUse').mockResolvedValue([{ roleId: 2, name: 'Default', isDefault: 0 }]);
		const add = vi.spyOn(userService, 'add');
		const result = await userService.batchAdd(c, 'email,password,role\nuser@example.com,,\n');
		expect(result.created).toEqual([]);
		expect(result.failed[0].reason).toBe('权限身份不存在');
		expect(add).not.toHaveBeenCalled();
	});
});
