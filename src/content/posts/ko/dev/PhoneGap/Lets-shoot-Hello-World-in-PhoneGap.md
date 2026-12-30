---
title: "PhoneGap으로 Hello World를 내 폰에 찍어보자"
description: "phonegap-cli로 프로젝트를 만들고 개발 서버를 띄운 뒤 안드로이드의 PhoneGap Developer 앱으로 연결해 확인한다."
createdAt: 2022-11-24T04:40:57.243Z
updatedAt: 2022-11-24T08:30:50.074Z
tags: ["phonegap"]
---

- 나는 CLI 성애자이니 `phonegap-cli`를 사용하여 내 폰에 Hello World를 찍어내겠다..!
- PhoneGap official site : http://phonegap.com/

## Requirement
- Node.js
- git

## Install `phonegap-cli`
```bash
sudo npm install phonegap --global
```

## Install PhoneGap Development App (Android)
![PhoneGap으로 Hello World를 내 폰에 찍어보자: Install PhoneGap Development App (Android)](https://cloud.githubusercontent.com/assets/8033320/20527118/82d35614-b10a-11e6-837d-31d3a528c490.png)
- [https://play.google.com/store/apps/details?id=com.adobe.phonegap.app](https://web.archive.org/web/20220507231424/https://play.google.com/store/apps/details?id=com.adobe.phonegap.app)

## Make New PhoneGap App Project
```bash
phonegap create phonegap-hello
```

## Running PhoneGap Development Server
```bash
cd phonegap-hello && phonegap serve
```
```bash
$ phonegap serve
[phonegap] starting app server...
[phonegap] listening on 192.168.0.254:3000
[phonegap] listening on xxx.xxx.xxx.xxx:3000
[phonegap] listening on xxx.xxx.xxx.xxx:3000
[phonegap] listening on xxx.xxx.xxx.xxx:3000
[phonegap]
[phonegap] ctrl-c to stop the server
[phonegap]
```

## Connect Your Android Device to PhoneGap Server
- Input server address at Phonegap Dev App

![PhoneGap으로 Hello World를 내 폰에 찍어보자: Connect Your Android Device to PhoneGap Server](https://cloud.githubusercontent.com/assets/8033320/20527078/56f5b88e-b10a-11e6-822e-dce06640bff6.png)

![PhoneGap으로 Hello World를 내 폰에 찍어보자: Connect Your Android Device to PhoneGap Server (2)](https://cloud.githubusercontent.com/assets/8033320/20527179/af5b110e-b10a-11e6-8004-9ae976c29f69.png)

## Modify Context
- Open `phonegap-hello/www/index.html`

![PhoneGap으로 Hello World를 내 폰에 찍어보자: Modify Context](https://cloud.githubusercontent.com/assets/8033320/20527236/e7c38e54-b10a-11e6-8513-a302322e12ba.png)

![PhoneGap으로 Hello World를 내 폰에 찍어보자: Modify Context (2)](https://cloud.githubusercontent.com/assets/8033320/20527289/16d84568-b10b-11e6-8daf-e53e655c1a5b.png)
