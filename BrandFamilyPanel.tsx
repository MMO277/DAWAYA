import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandPageConfig } from './brandPages';
import { coalesceGetJson } from './requestCoalescing';

type FamilyRow = {
  i: string;
  n: string;
  en?: string;
  st?: string;
  fm?: string;
  fmAr?: string;
  p?: number;
  op?: number;
  mf?: string;
  upd?: string;
};

type Family = { own: FamilyRow[]; alternatives: FamilyRow[]; ingredient: string };

type Editorial = {
  intro?: string[];
  strengthGuide?: { heading: string; columns: string[]; rows: string[][]; note?: string };
  dosing?: { heading: string; columns: string[]; rows: string[][]; note?: string };
  warnings?: { heading: string; items: string[] };
  decongestant?: { heading: string; body: string; linkId: string; linkLabel: string };
  faq?: { heading: string; items: { q: string; a: string }[] };
  sources?: { label: string; url: string }[];
};

const card: React.CSSProperties = {
  background: '#fff',
  border: '1px solid var(--line, #e2e8f0)',
  borderRadius: '16px',
  padding: '14px 16px',
  marginBottom: '12px',
};

const h2: React.CSSProperties = {
  margin: '0 0 10px',
  fontSize: '1.08rem',
  fontWeight: 900,
  color: 'var(--ink, #0D1F38)',
};

const th: React.CSSProperties = {
  background: '#F1F5F9',
  padding: '8px 10px',
  fontSize: '0.82rem',
  fontWeight: 800,
  color: '#0B2535',
  textAlign: 'right',
  borderBottom: '1px solid var(--line, #e2e8f0)',
};

const meta: React.CSSProperties = {
  fontSize: '0.74rem',
  color: '#64748B',
  marginTop: '3px',
  lineHeight: 1.5,
};

const td: React.CSSProperties = {
  padding: '8px 10px',
  fontSize: '0.85rem',
  color: '#1F2937',
  textAlign: 'right',
  borderBottom: '1px solid #EEF2F6',
  verticalAlign: 'top',
};

function money(value?: number) {
  if (!value || value <= 0) return '—';
  return `${Number.isInteger(value) ? value : value.toFixed(2)} ج.م`;
}

function SimpleTable({ columns, rows }: { columns: string[]; rows: React.ReactNode[][] }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '320px' }}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} style={th} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} style={td}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function BrandFamilyPanel({ config }: { config: BrandPageConfig }) {
  const [editorial, setEditorial] = useState<Editorial | null>(null);
  const [family, setFamily] = useState<Family | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      coalesceGetJson<Editorial>('catalogue-json:brand-family', config.editorialUrl),
      coalesceGetJson<Family>('catalogue-json:brand-family', config.familyUrl),
    ])
      .then(([nextEditorial, nextFamily]) => {
        if (cancelled) return;
        if (nextEditorial) setEditorial(nextEditorial);
        if (nextFamily) setFamily(nextFamily);
      })
      .catch(() => {
        /* the page still renders its own medicine content */
      });
    return () => {
      cancelled = true;
    };
  }, [config.editorialUrl, config.familyUrl]);

  const alternatives = family?.alternatives || [];
  const visible = useMemo(
    () => (showAll ? alternatives : alternatives.slice(0, 10)),
    [alternatives, showAll],
  );

  if (!editorial && !family) return null;

  return (
    <div dir="rtl" style={{ marginTop: '14px' }}>
      {editorial?.intro?.length ? (
        <div style={card}>
          {editorial.intro.map((paragraph) => (
            <p key={paragraph} style={{ margin: '0 0 10px', lineHeight: 1.8, color: '#334155' }}>
              {paragraph}
            </p>
          ))}
        </div>
      ) : null}

      {family ? (
        <div style={card}>
          <h2 style={h2}>أسعار تلفاست في مصر</h2>
          <SimpleTable
            columns={['العبوة', 'التركيز', 'السعر']}
            rows={family.own.map((item) => [
              <div>
                {item.i === 'eg-31471' ? <Link to={`/medicine/${item.i}`}>{item.n}</Link> : item.n}
                {item.upd ? <div style={meta}>آخر تحديث {item.upd}</div> : null}
              </div>,
              item.st || '—',
              <div>
                {money(item.p)}
                {item.op && item.op !== item.p ? <div style={meta}>كان {money(item.op)}</div> : null}
              </div>,
            ])}
          />
          <p style={{ margin: '10px 0 0', fontSize: '0.85rem', color: '#475569' }}>
            الأسعار كما سجلتها دوايا في التاريخ المذكور بجانب كل شكل، وقد تختلف في الصيدلية. حجوم
            العبوات مختلفة، فقارن العبوة بالعبوة.
          </p>
        </div>
      ) : null}

      {editorial?.strengthGuide ? (
        <div style={card}>
          <h2 style={h2}>{editorial.strengthGuide.heading}</h2>
          <SimpleTable
            columns={editorial.strengthGuide.columns}
            rows={editorial.strengthGuide.rows}
          />
          {editorial.strengthGuide.note ? (
            <p style={{ margin: '10px 0 0', fontSize: '0.85rem', color: '#475569' }}>
              {editorial.strengthGuide.note}
            </p>
          ) : null}
        </div>
      ) : null}

      {editorial?.dosing ? (
        <div style={card}>
          <h2 style={h2}>{editorial.dosing.heading}</h2>
          <SimpleTable columns={editorial.dosing.columns} rows={editorial.dosing.rows} />
          <p
            style={{
              margin: '10px 0 0',
              fontSize: '0.85rem',
              color: '#475569',
              background: '#FFFBEB',
              border: '1px solid #FDE68A',
              borderRadius: '12px',
              padding: '10px 12px',
              lineHeight: 1.7,
            }}
          >
            {editorial.dosing.note}
          </p>
        </div>
      ) : null}

      {editorial?.warnings ? (
        <div style={card}>
          <h2 style={h2}>{editorial.warnings.heading}</h2>
          <ul style={{ margin: 0, paddingInlineStart: '20px', lineHeight: 1.9, color: '#334155' }}>
            {editorial.warnings.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {editorial?.decongestant ? (
        <div style={card}>
          <h2 style={h2}>{editorial.decongestant.heading}</h2>
          <p style={{ margin: '0 0 8px', lineHeight: 1.8, color: '#334155' }}>
            {editorial.decongestant.body}
          </p>
          <Link to={`/medicine/${editorial.decongestant.linkId}`}>
            {editorial.decongestant.linkLabel}
          </Link>
        </div>
      ) : null}

      {alternatives.length ? (
        <div style={card}>
          <h2 style={h2}>البدائل بنفس المادة الفعالة ({alternatives.length})</h2>
          <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#475569', lineHeight: 1.7 }}>
            كل هؤلاء يحتوي على فيكسوفينادين، مرتبين من الأرخص. عدد الأقراص في العبوة يختلف من دواء
            لآخر، فالسعر وحده لا يكفي للمقارنة. الاختيار بينها للصيدلي أو الطبيب.
          </p>
          <SimpleTable
            columns={['الدواء', 'السعر']}
            rows={visible.map((item) => [
              <div>
                <Link to={`/medicine/${item.i}`}>{item.n}</Link>
                {[item.st, item.fmAr || item.fm].filter(Boolean).length ? (
                  <div style={meta}>
                    {[item.st, item.fmAr || item.fm].filter(Boolean).join(' · ')}
                  </div>
                ) : null}
              </div>,
              money(item.p),
            ])}
          />
          {alternatives.length > visible.length || showAll ? (
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              style={{
                marginTop: '10px',
                padding: '8px 14px',
                borderRadius: '999px',
                border: '1px solid var(--line, #e2e8f0)',
                background: 'var(--tint, #f8fafc)',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {showAll ? 'إظهار أقل' : `إظهار كل البدائل (${alternatives.length})`}
            </button>
          ) : null}
        </div>
      ) : null}

      {editorial?.faq?.items?.length ? (
        <div style={card}>
          <h2 style={h2}>{editorial.faq.heading}</h2>
          {editorial.faq.items.map((item) => (
            <details key={item.q} style={{ borderBottom: '1px solid #EEF2F6', padding: '8px 0' }}>
              <summary style={{ fontWeight: 800, cursor: 'pointer', color: '#0B2535' }}>
                {item.q}
              </summary>
              <p style={{ margin: '8px 0 0', lineHeight: 1.8, color: '#334155' }}>{item.a}</p>
            </details>
          ))}
        </div>
      ) : null}

      {editorial?.sources?.length ? (
        <div style={card}>
          <h2 style={h2}>المصادر</h2>
          <ul style={{ margin: 0, paddingInlineStart: '20px', fontSize: '0.85rem', color: '#475569' }}>
            {editorial.sources.map((source) => (
              <li key={source.url} style={{ marginBottom: '6px' }}>
                <a href={source.url} target="_blank" rel="nofollow noopener noreferrer">
                  {source.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
