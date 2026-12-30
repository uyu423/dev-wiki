---
title: "터미널에서 JIRA 이슈를 Chrome으로 바로 열기"
description: ".zshrc나 .bashrc에 함수를 추가해 이슈 번호만 치면 브라우저가 뜨게 한다. 터미널 성애자가 아니면 쓸 일이 없다."
createdAt: 2022-11-24T04:01:33.704Z
updatedAt: 2022-11-24T04:08:59.047Z
tags: ["terminal","chrome","jira"]
---

- 사실 Mac에서 알프레도? 알프레드? 그 친구를 쓰면 된다는데 나는 영 맥이랑 안친해서..
- `.zshrc` or `.bashrc` 에 추가
  ```bash
  j() { open -n -a "Google Chrome" --args "--new-tab" "http://jira.example.com/browse/$1" }
  jy() { open -n -a "Google Chrome" --args "--new-tab" "http://jira.example.com/browse/PROJ-$1" }
  js() { open -n -a "Google Chrome" --args "--new-tab" "http://jira.example.com/issues/?jql=text%20~%20\"$@\"" }
  ``` 
- example
  ```bash
  j PROJ-1234
  ```
  ```bash
  jy 1234
  ```
  ```sh
  js hello\ world
  ```
