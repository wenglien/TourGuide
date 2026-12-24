import React, { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Copy, ExternalLink, FileUp, Paperclip, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useLanguage } from '../../services/i18n';
import { useFeedback } from '../../ui/feedbackContext';
import { Sheet } from '../../ui/Sheet';
import { SAFE_MIME, safeUrl, toAttachment, type NewFile } from './attachments';
import { deleteBooking, deleteDocIn, saveBooking } from './boardService';
import { parseBookingText, parseEml, parseIcs } from './logic/importBooking';
import { BOOKING_TYPES, emptyBooking, type Booking, type BookingDraft, type BookingType, type Trip, type TripFile } from './model';

interface Draft { id: string | null; data: BookingDraft; files: NewFile[] }

const htmlToText = (html: string) => {
    // DOMParser never runs scripts or loads images
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,head').forEach((n) => n.remove());
    doc.querySelectorAll('br,p,div,tr,li,h1,h2,h3,h4,table').forEach((n) => n.append('\n'));
    doc.querySelectorAll('td,th').forEach((n) => n.append(' '));
    return doc.body?.textContent ?? '';
};

export const BookingsTab: React.FC<{ trip: Trip; bookings: Booking[]; files: TripFile[]; run: (w: Promise<unknown>) => void }> = ({ trip, bookings, files, run }) => {
    const { t } = useLanguage();
    const { toast, confirm } = useFeedback();
    const [queue, setQueue] = useState<Draft[]>([]);
    const [total, setTotal] = useState(0);
    const [paste, setPaste] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [viewing, setViewing] = useState<TripFile | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);

    const review = (drafts: Draft[]) => { setQueue(drafts); setTotal(drafts.length); };
    const fresh = (data: BookingDraft, extra: NewFile[] = []): Draft => ({ id: null, data, files: extra });

    const importFiles = async (list: File[]) => {
        setBusy(true);
        const drafts: Draft[] = [];
        for (const file of list) {
            try {
                if (/\.ics$/i.test(file.name) || file.type === 'text/calendar') {
                    drafts.push(...parseIcs(await file.text()).map((d) => fresh(d)));
                } else if (/\.eml$/i.test(file.name) || file.type === 'message/rfc822') {
                    const binary = Array.from(new Uint8Array(await file.arrayBuffer()), (b) => String.fromCharCode(b)).join('');
                    const mail = parseEml(binary);
                    const kept = (await Promise.all(mail.files.map((f) => toAttachment(new Blob([f.bytes as BlobPart], { type: f.mime }), f.name)))).filter((f) => f !== null);
                    if (kept.length < mail.files.length) toast(t('board.import.skipped'), 'error');
                    const events = mail.ics ? parseIcs(mail.ics) : [];
                    drafts.push(...(events.length
                        ? events.map((d, i) => fresh(d, i === 0 ? kept : []))
                        : [fresh(parseBookingText(mail.text || htmlToText(mail.html), trip, mail.subject), kept)]));
                } else if (file.type === 'text/plain' || file.type === 'text/html') {
                    const text = await file.text();
                    drafts.push(fresh(parseBookingText(file.type === 'text/html' ? htmlToText(text) : text, trip)));
                } else {
                    const kept = await toAttachment(file, file.name);
                    if (kept) drafts.push(fresh({ ...emptyBooking(), type: 'ticket', title: file.name.replace(/\.[^.]+$/, '').slice(0, 80) }, [kept]));
                    else toast(t('board.import.badFile', { name: file.name }), 'error');
                }
            } catch { toast(t('board.import.badFile', { name: file.name }), 'error'); }
        }
        setBusy(false);
        if (drafts.length) review(drafts);
    };

    const remove = async (b: Booking) => {
        const ok = await confirm({ title: t('board.booking.delete', { name: b.title }), confirmLabel: t('board.delete'), cancelLabel: t('common.cancel'), danger: true });
        if (ok) run(deleteBooking(trip.id, b.id, files));
    };
    const copy = async (ref: string) => {
        try { await navigator.clipboard.writeText(ref); toast(t('board.booking.copied', { ref })); } catch { toast(ref); }
    };

    const sorted = [...bookings].sort((a, b) => `${a.date || '9'}${a.time}`.localeCompare(`${b.date || '9'}${b.time}`));

    return (
        <div className="board-stack">
            <div className="board-actions">
                <button className="btn btn-primary" onClick={() => fileInput.current?.click()} disabled={busy}>
                    {busy ? <span className="spinner" aria-hidden="true" /> : <FileUp size={16} aria-hidden="true" />} {t('board.import.file')}
                </button>
                <button className="btn btn-secondary" onClick={() => setPaste('')}><ClipboardPaste size={16} aria-hidden="true" /> {t('board.import.paste')}</button>
                <button className="btn btn-secondary" onClick={() => review([fresh(emptyBooking())])}><Plus size={16} aria-hidden="true" /> {t('board.booking.add')}</button>
                <input ref={fileInput} type="file" hidden multiple accept=".eml,.ics,.pdf,.txt,.html,image/*,application/pdf,text/calendar,message/rfc822"
                    onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ''; void importFiles(list); }} />
            </div>
            <p className="field__hint">{t('board.import.hint')}</p>

            {sorted.length === 0 && <p className="muted">{t('board.booking.empty')}</p>}
            <ul className="board-cards">
                {sorted.map((b) => {
                    const mine = files.filter((f) => f.bookingId === b.id && SAFE_MIME.includes(f.mime));
                    const url = safeUrl(b.url);
                    return (
                        <li key={b.id} className="board-card">
                            <p className="board-card__top">
                                <span className="board-tag">{t(`board.booking.type.${b.type}`)}</span>
                                <span className="num">{[`${b.date} ${b.time}`.trim(), `${b.endDate} ${b.endTime}`.trim()].filter(Boolean).join(' – ')}</span>
                            </p>
                            <h3>{b.title}</h3>
                            {b.ref && (
                                <button className="board-ref" onClick={() => copy(b.ref)} aria-label={t('board.booking.copy', { ref: b.ref })}>
                                    <small>{t('board.booking.ref')}</small> <strong className="num">{b.ref}</strong> <Copy size={15} aria-hidden="true" />
                                </button>
                            )}
                            {b.place && <p className="muted">{b.place}</p>}
                            {b.note && <p className="board-note">{b.note}</p>}
                            <div className="board-card__actions">
                                {mine.map((f) => (
                                    <button key={f.id} className="btn btn-secondary btn-sm" onClick={() => setViewing(f)}><Paperclip size={14} aria-hidden="true" /> <span className="board-clip">{f.name}</span></button>
                                ))}
                                {url && <a className="btn btn-ghost btn-sm" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} aria-hidden="true" /> {t('board.booking.open')}</a>}
                                <button className="btn btn-ghost btn-sm" onClick={() => { const { id, ...data } = b; review([{ id, data, files: [] }]); }}><Pencil size={14} aria-hidden="true" /> {t('common.edit')}</button>
                                <button className="icon-btn" onClick={() => remove(b)} aria-label={t('board.booking.delete', { name: b.title })}><Trash2 size={16} aria-hidden="true" /></button>
                            </div>
                        </li>
                    );
                })}
            </ul>

            {paste !== null && (
                <Sheet open onClose={() => setPaste(null)} title={t('board.import.paste')} closeLabel={t('common.close')} footer={(
                    <div className="sheet__actions">
                        <button className="btn btn-primary" disabled={!paste.trim()} onClick={() => { review([fresh(parseBookingText(paste, trip))]); setPaste(null); }}>{t('board.import.read')}</button>
                    </div>
                )}>
                    <label className="field">
                        <span className="field__label">{t('board.import.paste.label')}</span>
                        <textarea className="input board-paste" value={paste} onChange={(e) => setPaste(e.target.value)} />
                        <span className="field__hint">{t('board.import.paste.hint')}</span>
                    </label>
                </Sheet>
            )}

            {queue[0] && (
                <BookingSheet
                    key={`${queue[0].id ?? 'new'}-${queue.length}`}
                    draft={queue[0]}
                    progress={total > 1 ? `${total - queue.length + 1}/${total}` : ''}
                    existing={files.filter((f) => f.bookingId === queue[0].id)}
                    onRemoveFile={(f) => run(deleteDocIn(trip.id, 'files', f.id))}
                    onSkip={() => setQueue((q) => q.slice(1))}
                    onSave={(data, extra) => { run(saveBooking(trip.id, queue[0].id, data, extra)); setQueue((q) => q.slice(1)); }}
                />
            )}
            {viewing && <FileSheet file={viewing} onClose={() => setViewing(null)} />}
        </div>
    );
};

const BookingSheet: React.FC<{
    draft: Draft; progress: string; existing: TripFile[]; onRemoveFile: (f: TripFile) => void; onSkip: () => void; onSave: (d: BookingDraft, files: NewFile[]) => void;
}> = ({ draft, progress, existing, onRemoveFile, onSkip, onSave }) => {
    const { t } = useLanguage();
    const { toast } = useFeedback();
    const [d, setD] = useState(draft.data);
    const [files, setFiles] = useState(draft.files);
    const set = (patch: Partial<BookingDraft>) => setD((x) => ({ ...x, ...patch }));
    const attach = async (list: File[]) => {
        for (const file of list) {
            const kept = await toAttachment(file, file.name);
            if (kept) setFiles((f) => [...f, kept]);
            else toast(t('board.import.badFile', { name: file.name }), 'error');
        }
    };
    const text = (key: 'title' | 'ref' | 'place' | 'url', wide = true, type = 'text') => (
        <label className={`field ${wide ? 'board-form__wide' : ''}`}>
            <span className="field__label">{t(`board.booking.${key}`)}</span>
            <input className="input" type={type} value={d[key]} maxLength={500} onChange={(e) => set({ [key]: e.target.value })} />
        </label>
    );
    const when = (key: 'date' | 'time' | 'endDate' | 'endTime') => (
        <label className="field">
            <span className="field__label">{t(`board.booking.${key}`)}</span>
            <input className="input num" type={/date/i.test(key) ? 'date' : 'time'} value={d[key]} onChange={(e) => set({ [key]: e.target.value })} />
        </label>
    );
    return (
        <Sheet open onClose={onSkip} closeLabel={t('common.close')} title={`${t(draft.id ? 'board.booking.edit' : 'board.booking.review')} ${progress}`.trim()} footer={(
            <div className="sheet__actions">
                {progress && <button className="btn btn-ghost" onClick={onSkip}>{t('board.booking.skip')}</button>}
                <button className="btn btn-primary" disabled={!d.title.trim()} onClick={() => onSave({ ...d, title: d.title.trim(), ref: d.ref.trim() }, files)}>{t('board.save')}</button>
            </div>
        )}>
            <div className="board-form">
                <label className="field board-form__wide">
                    <span className="field__label">{t('board.booking.type')}</span>
                    <select className="input" value={d.type} onChange={(e) => set({ type: e.target.value as BookingType })}>
                        {BOOKING_TYPES.map((x) => <option key={x} value={x}>{t(`board.booking.type.${x}`)}</option>)}
                    </select>
                </label>
                {text('title')}{text('ref')}
                {when('date')}{when('time')}{when('endDate')}{when('endTime')}
                {text('place')}{text('url', true, 'url')}
                <label className="field board-form__wide">
                    <span className="field__label">{t('board.note')}</span>
                    <textarea className="input" value={d.note} maxLength={2000} onChange={(e) => set({ note: e.target.value })} />
                </label>
                <div className="field board-form__wide">
                    <span className="field__label">{t('board.booking.files')}</span>
                    <ul className="board-files">
                        {existing.map((f) => (
                            <li key={f.id}><span>{f.name}</span><button className="icon-btn" onClick={() => onRemoveFile(f)} aria-label={t('plan2.reorder.remove', { name: f.name })}><X size={16} aria-hidden="true" /></button></li>
                        ))}
                        {files.map((f, i) => (
                            <li key={`${f.name}-${i}`}><span>{f.name}</span><button className="icon-btn" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label={t('plan2.reorder.remove', { name: f.name })}><X size={16} aria-hidden="true" /></button></li>
                        ))}
                    </ul>
                    <input type="file" multiple accept="image/*,application/pdf" aria-label={t('board.booking.files')}
                        onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ''; void attach(list); }} />
                    <span className="field__hint">{t('board.booking.files.hint')}</span>
                </div>
            </div>
        </Sheet>
    );
};

/** Shown from the device's own copy, so it opens without a signal. */
const FileSheet: React.FC<{ file: TripFile; onClose: () => void }> = ({ file, onClose }) => {
    const { t } = useLanguage();
    const [url, setUrl] = useState('');
    useEffect(() => {
        const made = URL.createObjectURL(new Blob([file.data.toUint8Array() as BlobPart], { type: file.mime }));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL must be made and revoked with the effect
        setUrl(made);
        return () => URL.revokeObjectURL(made);
    }, [file]);
    return (
        <Sheet open onClose={onClose} title={file.name} closeLabel={t('common.close')} footer={url && (
            <div className="sheet__actions">
                <a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer" download={file.mime === 'application/pdf' ? undefined : file.name}>
                    {t(file.mime === 'application/pdf' ? 'board.file.openPdf' : 'board.file.save')}
                </a>
            </div>
        )}>
            {url && (file.mime === 'application/pdf'
                ? <p className="muted">{t('board.file.pdf')}</p>
                : <img src={url} alt={file.name} />)}
        </Sheet>
    );
};
