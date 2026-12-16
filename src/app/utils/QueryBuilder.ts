import { excludeField } from "../constants";
import { toCents } from "./money";

/**
 * Builds a paginated Prisma findMany/count pair from URL query parameters.
 *
 * Security rules:
 * - The service's own filters (passed to filter()) ALWAYS win over URL
 *   parameters. Previously a URL like /bookings/me?touristId=<other user>
 *   replaced the "only my bookings" filter and leaked other users' data.
 * - Sensitive columns can never be filtered or sorted on.
 * - Public endpoints can restrict filters to an allow-list.
 * - Page size is capped so one request cannot dump a whole table.
 */

/** Any Prisma model delegate (prisma.user, prisma.listing, ...). */
type ModelDelegate = {
  // Prisma delegates have model-specific argument types; this class only
  // passes through arguments it built itself, so the parameter is untyped.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  findMany: (args: any) => Promise<unknown[]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  count: (args: any) => PromiseLike<unknown>;
};

type Where = Record<string, unknown>;

export type QueryBuilderOptions = {
  /** If set, only these query params may be used as filters. */
  allowedFilters?: string[];
  /** Default page size (default 10). */
  defaultLimit?: number;
  /** Maximum page size (default 100). */
  maxLimit?: number;
};

const BLOCKED_FIELDS = new Set(["password", "codeHash", "tokenHash"]);
const SAFE_FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BOOLEAN_FIELDS = new Set([
  "isActive",
  "isRecurring",
  "isApproved",
  "isBanned",
  "isEmailVerified",
]);

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPage: number;
};

export class QueryBuilder<TWhere extends object = Where> {
  private where: Where = {};
  private orderBy: Record<string, "asc" | "desc"> = {};
  private skip = 0;
  private take: number;
  private include: Record<string, unknown> | undefined = undefined;
  private readonly page: number;
  private readonly limit: number;

  constructor(
    private readonly model: ModelDelegate,
    private readonly query: Record<string, string>,
    private readonly options: QueryBuilderOptions = {}
  ) {
    const maxLimit = options.maxLimit ?? 100;
    const defaultLimit = options.defaultLimit ?? 10;

    const page = Math.floor(Number(query.page));
    const limit = Math.floor(Number(query.limit));
    this.page = Number.isFinite(page) && page >= 1 ? page : 1;
    this.limit =
      Number.isFinite(limit) && limit >= 1 ? Math.min(limit, maxLimit) : defaultLimit;
    this.take = this.limit;
  }

  private isFilterable(key: string): boolean {
    if (excludeField.includes(key) || BLOCKED_FIELDS.has(key)) return false;
    if (!SAFE_FIELD.test(key)) return false;
    if (this.options.allowedFilters) {
      return this.options.allowedFilters.includes(key);
    }
    return true;
  }

  /**
   * Applies filters from query parameters, then the service's own filters on
   * top, so the service's filters can never be overridden from the URL.
   */
  filter(serviceFilters?: TWhere): this {
    const fromQuery: Where = {};

    for (const [key, value] of Object.entries(this.query)) {
      if (value === undefined || value === null || value === "") continue;
      if (typeof value !== "string" || !this.isFilterable(key)) continue;

      if (key === "minPrice" || key === "maxPrice") {
        // Prices arrive in dollars; the column holds cents
        const range = (fromQuery.tourFeeCents as Record<string, number>) ?? {};
        const amount = Number(value);
        if (Number.isFinite(amount)) {
          range[key === "minPrice" ? "gte" : "lte"] = toCents(amount);
          fromQuery.tourFeeCents = range;
        }
      } else if (key === "language") {
        fromQuery.languages = { has: value };
      } else if (key === "city" || key === "country") {
        fromQuery[key] = { contains: value, mode: "insensitive" };
      } else if (BOOLEAN_FIELDS.has(key)) {
        fromQuery[key] = value === "true";
      } else {
        fromQuery[key] = value;
      }
    }

    this.where = { ...this.where, ...fromQuery, ...(serviceFilters as Where) };
    return this;
  }

  /** Case-insensitive search across the given fields (?search= or ?searchTerm=). */
  search(searchableFields: string[]): this {
    const searchTerm = this.query.search || this.query.searchTerm || "";
    if (searchTerm) {
      const conditions = searchableFields.map((field) => ({
        [field]: { contains: searchTerm, mode: "insensitive" },
      }));
      const existing = Array.isArray(this.where.OR) ? this.where.OR : [];
      // If the service already set an OR, both must hold.
      this.where =
        existing.length > 0
          ? { ...this.where, AND: [{ OR: existing }, { OR: conditions }], OR: undefined }
          : { ...this.where, OR: conditions };
    }
    return this;
  }

  /**
   * Sorting via ?sortBy=field&sortOrder=asc|desc or ?sort=-field.
   * Unknown fields are rejected by Prisma and returned as a 400.
   */
  sort(defaultSort: Record<string, "asc" | "desc"> = { createdAt: "desc" }): this {
    // Money is stored in cents: sorting by the dollar name sorts the cents column
    const fieldMap: Record<string, string> = {
      price: "tourFeeCents",
      tourFee: "tourFeeCents",
      rating: "avgRating",
    };

    let field: string | undefined;
    let order: "asc" | "desc" = "desc";

    if (this.query.sortBy) {
      field = this.query.sortBy;
      order = this.query.sortOrder === "asc" ? "asc" : "desc";
    } else if (this.query.sort) {
      const isDesc = this.query.sort.startsWith("-");
      field = isDesc ? this.query.sort.substring(1) : this.query.sort;
      order = isDesc ? "desc" : "asc";
    }

    if (field && SAFE_FIELD.test(field) && !BLOCKED_FIELDS.has(field)) {
      this.orderBy = { [fieldMap[field] ?? field]: order };
    } else {
      this.orderBy = defaultSort;
    }
    return this;
  }

  paginate(): this {
    this.skip = (this.page - 1) * this.limit;
    this.take = this.limit;
    return this;
  }

  includeRelations(include: Record<string, unknown>): this {
    this.include = include;
    return this;
  }

  /** Runs the query. Pass the row type, e.g. build<ListingWithImages>(). */
  async build<TRow = unknown>(): Promise<TRow[]> {
    const rows = await this.model.findMany({
      where: this.where,
      orderBy: this.orderBy,
      skip: this.skip,
      take: this.take,
      ...(this.include ? { include: this.include } : {}),
    });
    return rows as TRow[];
  }

  async getMeta(): Promise<PaginationMeta> {
    const total = Number(await this.model.count({ where: this.where }));
    return {
      page: this.page,
      limit: this.limit,
      total,
      totalPage: Math.ceil(total / this.limit),
    };
  }

  getWhere(): Where {
    return this.where;
  }
}
