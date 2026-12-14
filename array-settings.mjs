// Windhawk uses flattened registry names, such as icons[2].path.
export function buildSettings(definition, values, arrayCounts = new Map()) {
    const rows = [];
    const arrays = [];
    const seen = new Set();

    function scalar(name, label, node, fallback) {
        if (fallback !== null && typeof fallback === "object") throw Error(`Unsupported structured setting: ${name}`);
        const old = values[name];
        const type = old?.type || (typeof fallback === 'number' || typeof fallback === 'boolean' ? 'REG_DWORD' : 'REG_SZ');
        let value = old ? (type === 'REG_DWORD' ? Number(old.value) : old.value) : fallback;
        const boolean = typeof fallback === 'boolean';
        if (boolean) value = Boolean(Number(value));
        const options = (node.$options || []).flatMap(option =>
            option && typeof option === 'object'
                ? Object.entries(option).map(([value, text]) => ({value: type === 'REG_DWORD' ? Number(value) : value, text}))
                : [{value: option, text: String(option)}]);
        rows.push({name, label, description: node.$description || '', type, value,
            default: fallback, boolean, options, raw: false});
        seen.add(name);
    }

    function walk(nodes, prefix = '') {
        for (const node of nodes || []) {
            if (!node || typeof node !== 'object') continue;
            for (const [key, value] of Object.entries(node)) {
                if (key.startsWith('$')) continue;
                const name = prefix + key;
                if (Array.isArray(value)) {
                    const indices = new Set();
                    for (const n of Object.keys(values)) {
                        if (!n.startsWith(name + '[')) continue;
                        const match = n.slice(name.length).match(/^\[(\d+)\](?:\.|$)/);
                        if (match) indices.add(Number(match[1]));
                    }
                    if (arrayCounts.has(name)) {
                        for (let i = 0; i < arrayCounts.get(name); i++) indices.add(i);
                    } else if (!indices.size) {
                        if (value.every(Array.isArray)) value.forEach((_, i) => indices.add(i));
                        else if (value.some(v => v && typeof v === "object")) indices.add(0);
                        else value.forEach((_, i) => indices.add(i));
                    }
                    const ordered = [...indices].sort((a, b) => a - b);
                    // Windhawk object arrays commonly wrap the field list in a second list.
                    // Also accept a direct list of field definitions.
                    const isField = v => v && typeof v === 'object' && !Array.isArray(v);
                    const wrapped = value.length > 0 && value.every(v => Array.isArray(v) && v.every(isField));
                    const objects = value.length > 0 && value.every(isField);
                    arrays.push({name, label: node.$name || key, indices: ordered, supported: value.length > 0});
                    for (const i of ordered) {
                        const sample = value[i] ?? value[0];
                        if (wrapped) walk(sample, `${name}[${i}].`);
                        else if (objects) walk(value, `${name}[${i}].`);
                        else if (sample !== undefined) scalar(`${name}[${i}]`, node.$name || key, node, sample);
                    }
                } else if (value && typeof value === 'object') {
                    walk([value], name + '.');
                } else {
                    scalar(name, node.$name || key, node, value);
                }
            }
        }
    }
    walk(definition);
    for (const [name, entry] of Object.entries(values)) {
        if (seen.has(name)) continue;
        rows.push({name, label: name, type: entry.type, value: entry.type === 'REG_DWORD' ? Number(entry.value) : entry.value, raw: true, options: []});
    }
    return {rows, arrays};
}

export function serialize(rows) {
    return Object.fromEntries(rows.map(r => {
        if (r.value !== null && typeof r.value === 'object') throw Error(`Invalid structured value: ${r.name}`);
        return [r.name, {type: r.type, value: r.boolean ? Number(r.value) : r.value}];
    }));
}

export function arrayEdit(values, name, indices, action, index) {
    const order = [...indices];
    const pos = order.indexOf(index);
    if (action === 'add') order.push(null);
    else if (pos < 0) throw Error('Unknown array entry');
    else if (action === 'remove') order.splice(pos, 1);
    else if (action === 'duplicate') order.splice(pos + 1, 0, index);
    else if (action === 'up' && pos > 0) [order[pos - 1], order[pos]] = [order[pos], order[pos - 1]];
    else if (action === 'down' && pos < order.length - 1) [order[pos + 1], order[pos]] = [order[pos], order[pos + 1]];
    const result = {};
    const entries = new Map();
    for (const [key, value] of Object.entries(values)) {
        const match = key.startsWith(name + '[') && key.slice(name.length).match(/^\[(\d+)\](.*)$/);
        if (!match) { result[key] = value; continue; }
        const i = Number(match[1]);
        if (!entries.has(i)) entries.set(i, []);
        entries.get(i).push([match[2], value]);
    }
    order.forEach((old, i) => {
        for (const [suffix, value] of entries.get(old) || []) result[`${name}[${i}]${suffix}`] = value;
    });
    return {values: result, count: order.length};
}
