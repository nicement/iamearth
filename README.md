# 나는 지구 (I Am Earth)

폰을 하늘로 들면 지금 그 방향에 있는 해, 달, 행성, 별자리를 3D 로 보여 주는 어린이용 웹앱입니다.

https://iamearth.web.app

천체 위치는 기기 안에서 계산하며, 위치와 센서 정보를 밖으로 보내지 않습니다.

## 실행

Node.js 가 필요합니다. 설정할 환경변수는 없습니다.

```sh
npm install
npm run dev
npm test
```

휴대폰의 방향 센서와 위치는 HTTPS 주소에서만 동작합니다.

## 빌드와 배포

```sh
npm run build
npm run deploy
```

배포에는 Firebase CLI 가 필요합니다.

## 저작권

Copyright (c) 2026 nicement. 모든 권리 보유, 사용 허락 없음.

별·별자리 자료와 달·해·행성 사진은 예외이며 각각 원래 라이선스를 따릅니다. 자세한 내용은 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 에 있습니다.
