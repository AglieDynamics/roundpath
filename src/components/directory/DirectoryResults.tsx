import Link from "next/link";
import { SignInNotice, authHrefs } from "@/components/site/SignInNotice";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/States";
import {
  DIRECTORY_SORTS,
  DIRECTORY_SORT_LABEL,
  activeFilters,
  clearedQuery,
  directoryHref,
  filterInvestors,
  pageWindow,
  paginate,
  sortInvestors,
  type DirectoryQuery,
} from "@/lib/directory/query";
import { getShortlistedIds } from "@/lib/directory/shortlist";
import type { DirectoryData } from "@/lib/directory/types";
import type { Viewer } from "@/lib/directory/viewer";
import { integer } from "@/lib/format";
import { InvestorCard } from "./InvestorCard";
import s from "./directory.module.css";

function Pagination({ query, page, pageCount }: { query: DirectoryQuery; page: number; pageCount: number }) {
  if (pageCount <= 1) return null;
  const href = (p: number) => directoryHref({ ...query, page: p });
  return (
    <nav className={s.pagination} aria-label="Pages">
      {page > 1 ? (
        <Link href={href(page - 1)} rel="prev">
          Previous
        </Link>
      ) : null}
      {pageWindow(page, pageCount).map((p, i) =>
        p === "gap" ? (
          <span key={`gap-${i}`} className={s.gap} aria-hidden="true">
            …
          </span>
        ) : (
          <Link key={p} href={href(p)} aria-current={p === page ? "page" : undefined} className="num">
            <span className="visually-hidden">Page </span>
            {integer(p)}
          </Link>
        ),
      )}
      {page < pageCount ? (
        <Link href={href(page + 1)} rel="next">
          Next
        </Link>
      ) : null}
    </nav>
  );
}

/** Filters, sorts and pages the directory for `query`. */
export async function DirectoryResults({ query, data, viewer }: { query: DirectoryQuery; data: DirectoryData; viewer: Viewer | null }) {
  const matches = sortInvestors(filterInvestors(data.investors, query), query.sort);
  const page = paginate(matches, query.page);
  const current = { ...query, page: page.page };
  const savedIds = new Set(viewer ? await getShortlistedIds(viewer.user.id) : []);
  const signInHref = viewer ? null : authHrefs(directoryHref(current)).signIn;
  const filters = activeFilters(query);

  return (
    <div className={s.results}>
      <div className={s.resultsHead}>
        <div>
          <h2>
            <span className="num">{integer(page.total)}</span> {page.total === 1 ? "investor" : "investors"}
          </h2>
          {page.total > 0 ? (
            <p className={s.resultsSub}>
              Showing{" "}
              <span className="num">
                {page.from === page.to ? integer(page.from) : `${integer(page.from)}–${integer(page.to)}`}
              </span>
            </p>
          ) : null}
        </div>
        <nav className={s.sort} aria-label="Sort investors">
          <span className={s.sortLabel}>Sort</span>
          {DIRECTORY_SORTS.map((sort) => (
            <Link
              key={sort}
              href={directoryHref({ ...query, sort, page: 1 })}
              replace
              scroll={false}
              aria-current={sort === query.sort ? "true" : undefined}
            >
              {DIRECTORY_SORT_LABEL[sort]}
            </Link>
          ))}
        </nav>
      </div>

      {filters.length > 0 ? (
        <ul className={s.active} aria-label="Active filters">
          {filters.map((filter) => (
            <li key={filter.key}>
              <Link href={directoryHref(filter.without)} replace scroll={false}>
                <span className="visually-hidden">Remove filter: </span>
                {filter.label}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </Link>
            </li>
          ))}
          <li>
            <Link href={directoryHref(clearedQuery(query))} replace scroll={false} className={s.clearAll}>
              Clear all
            </Link>
          </li>
        </ul>
      ) : null}

      {!viewer ? <SignInNotice next={directoryHref(current)} /> : null}

      {page.items.length === 0 ? (
        <EmptyState
          title="No investors match these filters"
          actions={
            <ButtonLink href={directoryHref(clearedQuery(query))} variant="secondary">
              Clear all filters
            </ButtonLink>
          }
        >
          Remove a filter to widen the search, or try a shorter keyword.
        </EmptyState>
      ) : (
        <ul className={s.grid}>
          {page.items.map((investor) => (
            <InvestorCard key={investor.id} investor={investor} saved={savedIds.has(investor.id)} signInHref={signInHref} />
          ))}
        </ul>
      )}

      <Pagination query={query} page={page.page} pageCount={page.pageCount} />
    </div>
  );
}

export function DirectoryResultsSkeleton() {
  return (
    <div role="status" aria-label="Loading investors" className={s.results}>
      <Skeleton height={30} width={220} />
      <div className={s.grid}>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} height={210} />
        ))}
      </div>
    </div>
  );
}
