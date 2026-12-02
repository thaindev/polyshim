import { type Claim, formatDate, formatUtc, relativeTime } from "../model/claims";
import styles from "../Jwt.module.css";

/** Registered claims with dates shown locally, relative to now, and in UTC. */
export function ClaimList({ claims, now }: { claims: readonly Claim[]; now: number }) {
  if (claims.length === 0) return null;
  return (
    <section className={styles.section} aria-label="Claims">
      <h2 className={styles.sectionTitle}>Claims</h2>
      <dl className={styles.claims}>
        {claims.map((c) => (
          <div key={c.name} className={styles.claim}>
            <dt>
              {c.label} <code>{c.name}</code>
            </dt>
            <dd>
              {c.time === undefined ? (
                c.value
              ) : (
                <>
                  {formatDate(c.time)} <span className={styles.relative}>({relativeTime(c.time, now)})</span>
                  {/* UTC and the raw value, for matching server logs. */}
                  <span className={styles.utc}>
                    {formatUtc(c.time)} · {c.value}
                  </span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
