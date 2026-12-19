import BizError from '../error/biz-error';

const MAX_CSV_BYTES = 256 * 1024;
const MAX_IMPORT_ROWS = 200;
const CSV_COLUMNS = ['email', 'password', 'role'];

function invalidCsv() {
	return BizError.translated('importCsvInvalid', 400);
}

function parseCsvRecords(source) {
	const records = [];
	let row = [];
	let cell = '';
	let quoted = false;
	let afterQuote = false;

	for (let index = 0; index < source.length; index++) {
		const char = source[index];
		if (quoted) {
			if (char === '"' && source[index + 1] === '"') {
				cell += '"';
				index++;
			} else if (char === '"') {
				quoted = false;
				afterQuote = true;
			} else {
				cell += char;
			}
			continue;
		}

		if (afterQuote) {
			if (char === ',') {
				row.push(cell);
				cell = '';
				afterQuote = false;
				continue;
			}
			if (char === '\r' || char === '\n') {
				if (char === '\r' && source[index + 1] === '\n') index++;
				row.push(cell);
				records.push(row);
				row = [];
				cell = '';
				afterQuote = false;
				continue;
			}
			if (char === ' ' || char === '\t') continue;
			throw invalidCsv();
		}

		if (char === '"' && cell === '') {
			quoted = true;
		} else if (char === ',') {
			row.push(cell);
			cell = '';
		} else if (char === '\r' || char === '\n') {
			if (char === '\r' && source[index + 1] === '\n') index++;
			row.push(cell);
			records.push(row);
			row = [];
			cell = '';
		} else {
			cell += char;
		}
	}

	if (quoted) throw invalidCsv();
	if (afterQuote || cell !== '' || row.length > 0) {
		row.push(cell);
		records.push(row);
	}
	return records.filter(record => record.some(value => value.trim() !== ''));
}

export function parseUserImportCsv(text) {
	if (typeof text !== 'string' || text.trim() === '') {
		throw BizError.translated('importCsvEmpty', 400);
	}
	if (new TextEncoder().encode(text).length > MAX_CSV_BYTES) {
		throw BizError.translated('importCsvTooLarge', 400);
	}

	const records = parseCsvRecords(text.replace(/^\uFEFF/, ''));
	if (records.length === 0) throw BizError.translated('importCsvEmpty', 400);

	const header = records[0].map(value => value.trim().toLowerCase());
	if (header.length !== CSV_COLUMNS.length
		|| new Set(header).size !== header.length
		|| header.some(column => !CSV_COLUMNS.includes(column))
		|| !header.includes('email')) {
		throw BizError.translated('importCsvHeader', 400);
	}

	const rows = records.slice(1);
	if (rows.length === 0) throw BizError.translated('importCsvNoRows', 400);
	if (rows.length > MAX_IMPORT_ROWS) throw BizError.translated('importCsvTooMany', 400);

	const columns = Object.fromEntries(CSV_COLUMNS.map(name => [name, header.indexOf(name)]));
	return rows.map((values, index) => {
		const rowNumber = index + 2;
		if (values.slice(header.length).some(value => value.trim() !== '')) {
			throw BizError.translated('importCsvRowColumns', 400, { row: rowNumber });
		}
		const value = name => (values[columns[name]] || '').trim();
		return {
			row: rowNumber,
			email: value('email').toLowerCase(),
			password: value('password'),
			role: value('role'),
		};
	});
}
