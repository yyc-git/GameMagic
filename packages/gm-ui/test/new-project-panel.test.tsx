import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { NewProjectPanel } from "../src/components";

function Harness({ submitted }: { submitted: { value: boolean } }): JSX.Element {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  return (
    <NewProjectPanel
      name={name}
      description={description}
      onNameChange={setName}
      onDescriptionChange={setDescription}
      onSubmit={() => {
        submitted.value = true;
      }}
    />
  );
}

test("新建项目面板提供项目名与项目描述两个字段", () => {
  const submitted = { value: false };
  render(<Harness submitted={submitted} />);

  const nameInput = screen.getByPlaceholderText("项目名");
  const descriptionInput = screen.getByPlaceholderText("项目描述");
  expect(nameInput).toBeInTheDocument();
  expect(descriptionInput).toBeInTheDocument();
  expect(screen.getByText("提交")).toBeDisabled();

  fireEvent.change(nameInput, { target: { value: "星空物语" } });
  fireEvent.change(descriptionInput, { target: { value: "一个关于星空的小游戏" } });
  expect(nameInput).toHaveValue("星空物语");
  expect(descriptionInput).toHaveValue("一个关于星空的小游戏");
  expect(screen.getByText("提交")).not.toBeDisabled();

  fireEvent.click(screen.getByText("提交"));
  expect(submitted.value).toBe(true);
});
