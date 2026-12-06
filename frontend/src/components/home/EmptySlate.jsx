import s from './HomePage.module.css';

export default function EmptySlate({ icon, label, cta, onCta }) {
  return (
    <div className={s.emptySlate}>
      <span className={s.emptyIco}>{icon}</span>
      <p>{label}</p>
      {cta && <button className={s.emptyBtn} onClick={onCta}>{cta}</button>}
    </div>
  );
}
