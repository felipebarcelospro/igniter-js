import { describe, it, expect } from "vitest";
import { IgniterCollectionPath } from "./path";

describe("IgniterCollectionPath.extract", () => {
  it("should extract variables from a POSIX absolute path", () => {
    const result = IgniterCollectionPath.extract(
      ".fractal/agents/{agent}/AGENT.md",
      "/home/user/.fractal/agents/atlas/AGENT.md"
    );
    expect(result).toEqual({ agent: "atlas" });
  });

  it("should extract variables from a Windows absolute path", () => {
    const result = IgniterCollectionPath.extract(
      ".fractal/agents/{agent}/AGENT.md",
      "C:\\Users\\dev\\.fractal\\agents\\atlas\\AGENT.md"
    );
    expect(result).toEqual({ agent: "atlas" });
  });

  it("should extract variables from a Windows path with multiple variables", () => {
    const result = IgniterCollectionPath.extract(
      "agents/{agent}/{id}.md",
      "D:\\projects\\content\\agents\\lia\\123.md"
    );
    expect(result).toEqual({ agent: "lia", id: "123" });
  });

  it("should accept patterns written with backslash separators", () => {
    const result = IgniterCollectionPath.extract(
      ".fractal\\agents\\{agent}\\AGENT.md",
      "C:\\Users\\dev\\.fractal\\agents\\atlas\\AGENT.md"
    );
    expect(result).toEqual({ agent: "atlas" });
  });

  it("should handle mixed separators in the file path", () => {
    const result = IgniterCollectionPath.extract(
      ".fractal/agents/{agent}/AGENT.md",
      "C:/Users\\dev/.fractal\\agents\\atlas/AGENT.md"
    );
    expect(result).toEqual({ agent: "atlas" });
  });

  it("should extract from relative paths", () => {
    const result = IgniterCollectionPath.extract(
      "agents/{agent}/{id}.md",
      "agents/lia/123.md"
    );
    expect(result).toEqual({ agent: "lia", id: "123" });
  });

  it("should extract from a simple filename pattern", () => {
    const result = IgniterCollectionPath.extract("{id}.mdx", "my-post.mdx");
    expect(result).toEqual({ id: "my-post" });
  });

  it("should return null when the path does not match", () => {
    const result = IgniterCollectionPath.extract(
      ".fractal/agents/{agent}/AGENT.md",
      "C:\\Users\\dev\\.fractal\\agents\\atlas\\PROFILE.md"
    );
    expect(result).toBeNull();
  });

  it("should return null for a POSIX path that does not match", () => {
    const result = IgniterCollectionPath.extract(
      ".fractal/agents/{agent}/AGENT.md",
      "/home/user/.fractal/agents/atlas/PROFILE.md"
    );
    expect(result).toBeNull();
  });
});

describe("IgniterCollectionPath.extractId", () => {
  it("should extract the id from a Windows absolute path", () => {
    const result = IgniterCollectionPath.extractId(
      "content/posts/{id}.mdx",
      "C:\\Users\\dev\\content\\posts\\hello-world.mdx"
    );
    expect(result).toBe("hello-world");
  });
});

describe("IgniterCollectionPath.basename", () => {
  it("should return the filename from a POSIX path", () => {
    expect(IgniterCollectionPath.basename("/home/user/file.md")).toBe("file.md");
  });

  it("should return the filename from a Windows path", () => {
    expect(IgniterCollectionPath.basename("C:\\Users\\dev\\file.md")).toBe("file.md");
  });

  it("should return the filename from a path with mixed separators", () => {
    expect(IgniterCollectionPath.basename("C:/Users\\dev/file.md")).toBe("file.md");
  });

  it("should handle trailing separators", () => {
    expect(IgniterCollectionPath.basename("C:\\Users\\dev\\")).toBe("dev");
    expect(IgniterCollectionPath.basename("/home/user/")).toBe("user");
  });

  it("should return empty string for root paths", () => {
    expect(IgniterCollectionPath.basename("/")).toBe("");
  });
});

describe("IgniterCollectionPath.matches", () => {
  it("should match a Windows absolute path", () => {
    const result = IgniterCollectionPath.matches(
      ".fractal/agents/{agent}/AGENT.md",
      "C:\\Users\\dev\\.fractal\\agents\\atlas\\AGENT.md"
    );
    expect(result).toBe(true);
  });

  it("should not match a Windows path with the wrong filename", () => {
    const result = IgniterCollectionPath.matches(
      ".fractal/agents/{agent}/AGENT.md",
      "C:\\Users\\dev\\.fractal\\agents\\atlas\\OTHER.md"
    );
    expect(result).toBe(false);
  });
});
