import { describe, expect, it } from "vitest";
import { parseFrontmatter, parseMarkdownTable } from "../src/markdown.js";

describe("markdown helpers", () => {
  it("parses v0.7 frontmatter and tables", () => {
    const record = parseFrontmatter(
      `---\nid: prop_nw11\ncompany: Northwind Security\n---\n\nWhy this role\n`,
    );
    expect(record.data.company).toBe("Northwind Security");
    const rows = parseMarkdownTable(
      `| id | name |\n|----|------|\n| contact_example | Jane Doe |\n`,
    );
    expect(rows[0]?.name).toBe("Jane Doe");
  });
});
