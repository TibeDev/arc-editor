import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ProjectSwitcher from "./AgentProjectSwitcher";
import type { AgentProject } from "../../../../lib/agents/types";

const projects: AgentProject[] = [
  {
    id: "project-1",
    path: "/tmp/one",
    name: "One",
    trusted: true,
    createdAt: "now",
    updatedAt: "now",
  },
  {
    id: "project-2",
    path: "/tmp/two",
    name: "Two",
    trusted: true,
    createdAt: "now",
    updatedAt: "now",
  },
];

describe("ProjectSwitcher", () => {
  it("keeps the menu open after picking a project", async () => {
    const user = userEvent.setup();
    const onSwitchProject = vi.fn();
    render(
      <ProjectSwitcher
        projects={projects}
        computers={[]}
        projectId="project-1"
        projectName="One"
        onSwitchProject={onSwitchProject}
      />,
    );
    await user.click(screen.getByRole("button", { name: "One" }));
    await user.click(screen.getByText("Two").closest("button")!);
    expect(onSwitchProject).toHaveBeenCalledWith("project-2");
    expect(screen.getByText("Two")).toBeTruthy();
  });
});
