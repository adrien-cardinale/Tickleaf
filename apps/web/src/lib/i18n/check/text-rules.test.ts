import { expect, test } from "bun:test"
import { textProblems } from "./text-rules"

test("garde les noms qui ne se traduisent pas", () => {
  expect(textProblems("pl", "Pokaż kod", "Show the QR code")).toEqual(["must keep QR"])
  expect(textProblems("pl", "Pokaż kod QR", "Show the QR code")).toEqual([])
})

test("accepte le nom chinois du code QR", () => {
  expect(textProblems("zh-Hans", "显示二维码", "Show the QR code")).toEqual([])
})
