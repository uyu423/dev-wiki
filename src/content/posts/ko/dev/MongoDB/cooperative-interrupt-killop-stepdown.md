---
title: "MongoDB killOp·stepDown·SIGTERM은 엔진 안에서 도는 스레드를 끊지 못한다"
description: "killOp·maxTimeMS·replSetStepDown·SIGTERM은 종료 표시를 남기고 대상 스레드가 멈추기를 기다리는 협조형이라 엔진 안 스레드를 끊지 못한다. 그래서 쓰기 주체를 먼저 멈춘 뒤 primary를 내린다."
createdAt: 2026-11-05T04:57:19.759Z
updatedAt: 2026-11-05T04:59:29.059Z
tags: ["runbook","mongodb","killop","replsetstepdown","replica-set","incident-response"]
---

MongoDB 샤드 클러스터 쓰기 경로 시리즈의 4/6편이다.

> [!NOTE]
> **이 글이 답하는 질문**: primary의 쓰기가 멈췄을 때 killOp·maxTimeMS·replSetStepDown·정상 종료(SIGTERM)는 왜 듣지 않는가? 그때 무엇을 어떤 순서로 해야 하는가?\
> **기준 버전**: MongoDB 4.2. 공식 문서 `v4.2` 브랜치와 서버 소스 태그 `r4.2.12`를 읽었다. 최신 버전은 확인하지 않았다.

MongoDB가 작업을 멈추는 수단은 대부분 협조형이다. 종료 표시를 남기고 대상 스레드가 그 표시를 확인하기를 기다린다. 스토리지 엔진(WiredTiger) 안에서 도는 스레드는 표시를 확인하지 못하므로 killOp도 replSetStepDown도 정상 종료도 그 스레드를 멈추지 못한다. 남는 수단은 공식 문서가 금지한 `kill -9`뿐이다. 그래서 쓰기 주체(클러스터에 쓰기를 보내는 API 서버·배치·컨슈머)를 먼저 멈추고 primary를 내리는 순서를 지켜야 한다.

## 배경: interrupt point와 종료 표시

**interrupt point**는 작업이 안전하게 중단될 수 있는 자리다. 4.2 용어집의 정의다.

> "A point in an operation's lifecycle when it can safely abort. MongoDB only terminates an operation at designated interrupt points."

서버 소스에서 작업 하나는 `OperationContext` 객체 하나다. killOp은 이 객체에 `markKilled`를 부를 뿐이다. 소스 주석에 따르면 그 뒤로 작업 스레드가 `checkForInterrupt`를 부를 때마다 지정한 오류 코드를 돌려받는다(`src/mongo/db/operation_context.h:261-272 (r4.2.12)`).

killOp 문서의 표현은 이렇다.

> "Operations may not actually be terminated until they reach an appropriate interruption point."

작업이 끝났는지는 `db.currentOp()`로 다시 확인해야 한다. killOp이 돌려주는 `ok: 1`은 표시에 성공했다는 응답이다.

## 수단마다 무엇을 끊나

### killOp과 maxTimeMS: 줄 선 작업은 끊는다

쓰기 작업은 엔진에 들어가기 전에 write ticket(동시 쓰기 입장권, 4.2 기본 128개)을 받는다. ticket을 기다리는 동안은 중단할 수 있다. 4.2 소스는 ticket 대기에 `OperationContext`를 넘겨서 대기 중에도 종료 표시를 확인하게 한다(`src/mongo/db/concurrency/lock_state.cpp:343-349 (r4.2.12)`).

maxTimeMS도 같은 방식이다. 문서는 마감이 지나면 "MongoDB interrupts the operation at the next interrupt point"라고 적는다.

killOp과 maxTimeMS가 끊는 것은 ticket 대기 줄에 선 작업까지다. 이미 ticket을 받고 엔진 안에 들어간 작업은 끊지 못한다. WiredTiger의 스냅샷 대기 루프에는 `checkForInterrupt` 호출이 없다(`src/third_party/wiredtiger/src/txn/txn.c:196-235 (r4.2.12)`). 이 루프가 어떻게 끝없이 도는지는 [WiredTiger 스냅샷 pause 루프 livelock](/ko/dev/MongoDB/wiredtiger-snapshot-spin-livelock)에서 다룬다.

샤드 클러스터에서는 함정이 하나 더 있다. mongos에서 보낸 killOp은 쓰기 작업을 shard로 전파하지 않는다.

> "The killOp command from the mongos does not propagate to the shards when the operation to be killed is a write operation."

쓰기 작업은 그 shard의 primary mongod에 직접 접속해 끊어야 한다.

### replSetStepDown: 함께 쥔 락을 혼자 쥐어야 한다

락 모드 두 가지부터 본다.

| 모드 | 뜻 | 여러 작업이 동시에 쥘 수 있나 |
|---|---|---|
| IX (intent exclusive) | 쓰기 의도를 밝히는 공유 모드 | 쥘 수 있다 |
| X (exclusive) | 배타 모드 | 혼자만 쥔다 |

X를 원하는 쪽은 IX를 쥔 작업이 전부 놓을 때까지 기다린다. 예를 들어 IX를 쥔 작업이 128개면 128개가 모두 놓아야 X를 얻는다. 127개가 끝나도 1개가 남으면 얻지 못한다.

4.2에서 primary가 secondary로 내려가려면 **RSTL**(ReplicationStateTransitionLock, 복제 상태 전환 락)을 X로 쥐어야 한다. 읽기·쓰기 작업은 모두 글로벌 락(mongod 인스턴스 전체에 거는 락)을 쥐기 전에 RSTL을 IX로 쥔다.

`secondaryCatchUpPeriodSecs`(기본 10초)는 secondary가 primary를 따라잡기를 기다리는 시간이다.

`replication_coordinator_impl.cpp (r4.2.12)`의 stepDown 흐름은 다음과 같다.

1. 마감 시각을 정한다. `force`가 없으면 `secondaryCatchUpPeriodSecs`까지, `force: true`면 stepDown 기간 전체까지다(2054-2058행).
2. RSTL X 요청을 줄에 세운다(1927행).
3. 별도 스레드가 로그에 `Starting to kill user operations`를 남기고 쓰기와 충돌하는 작업에 종료 표시를 한다(1887-1913행, 1946행).
4. 마감까지 RSTL X를 기다린다. 얻지 못하면 `LockTimeout`(`Unable to acquire lock ... within ...`)으로 실패한다(`lock_state.cpp:964-966`).

3단계의 표시도 killOp과 같은 협조형이다. 엔진 안 스레드는 표시를 확인하지 못하므로 RSTL IX를 놓지 않는다. 그래서 4단계에서 마감에 걸린다. `force: true`는 마감을 늘릴 뿐 RSTL X가 필요한 점은 같다.

문서에 따르면 `secondaryCatchUpPeriodSecs` 안에 따라잡은 secondary가 없어도 stepDown은 오류를 낸다. 오류 메시지가 `Unable to acquire lock`이면 catch-up이 아니라 RSTL X에서 막힌 것이다.

### SIGTERM: 정상 종료도 같은 락을 기한 없이 기다린다

4.2 문서는 primary가 SIGTERM을 받으면 종료 전에 stepDown을 시도한다고 적는다. stepDown이 실패해도 종료는 계속한다(SERVER-38994에서 3.6.15·4.0.8·4.1.10에 도입).

`src/mongo/db/db.cpp (r4.2.12)`의 종료 경로는 다음 순서로 진행한다.

```
Enqueuing the ReplicationStateTransitionLock for shutdown   # RSTL X 요청
Killing all operations for shutdown                         # 전체 종료 표시
Acquiring the ReplicationStateTransitionLock for shutdown   # RSTL X 대기, Date_t::max() (1013-1029행)
Acquiring the global lock for shutdown                      # 글로벌 X 대기, Date_t::max() (1102-1106행)
```

`Date_t::max()`는 기한을 두지 않는 값이다. 그래서 엔진 안 스레드가 RSTL과 글로벌 락을 놓지 않으면 정상 종료는 끝나지 않는다. 소스를 읽고 내린 추론이다.

### kill -9: 유일하게 듣지만 공식 문서가 금지한다

SIGKILL을 보내면 운영체제가 협조를 구하지 않고 프로세스를 바로 끝낸다. 4.2 문서는 경고 상자에 이렇게 적는다.

> "Never use kill -9 (i.e. SIGKILL) to terminate a mongod instance."

kill -9 뒤의 journal 복구 동작은 확인하지 않았다. 그래서 kill -9는 판별(아래 「대응 순서」 1단계)을 마친 뒤에 쓰는 마지막 수단으로 둔다.

### 한눈에 비교

| 명령 | 하는 일 | 엔진 안 스레드에 닿나 | 대신 끊기는 것 |
|---|---|---|---|
| `killOp` | 대상 작업에 종료 표시 | 닿지 않음 | ticket 대기 중인 작업 |
| `maxTimeMS` | 마감 뒤 다음 interrupt point에서 중단 | 닿지 않음 | ticket 대기 줄에 선 작업 |
| `replSetStepDown` | 쓰기 작업에 종료 표시 후 RSTL X 대기 | 닿지 않음(마감 뒤 `LockTimeout`) | interrupt point에 오는 쓰기 작업 |
| SIGTERM | stepDown 시도, 전체 종료 표시, 락 무기한 대기 | 닿지 않음(종료가 끝나지 않음, 추론) | interrupt point에 오는 작업 |
| `kill -9` | 운영체제가 프로세스를 즉시 종료 | 닿음 | 진행 중인 작업 전부 |

## 운영에서 보이는 신호

협조형 수단이 대상 스레드를 멈추지 못하면 다음과 같이 보인다.

- killOp이 `ok: 1`을 돌려줬는데 `db.currentOp()`에 같은 opid가 계속 남는다.
- `replSetStepDown`은 마감(기본 `secondaryCatchUpPeriodSecs`)이 지난 뒤 실패한다. 오류는 `LockTimeout`이고 로그에는 `Starting to kill user operations`가 남아 있다.
- SIGTERM을 보낸 mongod의 로그가 위 종료 경로의 셋째 또는 넷째 줄에서 멈춘다.

## 대응 순서

primary가 엔진 안에서 멈춘 것으로 보이면 운영자는 아래 순서를 따른다.

1. **판별한다.** write ticket이 0개 남고 CPU가 100%인데 쓰기 처리량이 늘지 않는지 본다. 세 신호가 함께 보이면 [엔진 안 spin](/ko/dev/MongoDB/wiredtiger-snapshot-spin-livelock)을 의심한다. heartbeat가 살아 있어 [failover는 일어나지 않는다](/ko/dev/MongoDB/primary-alive-but-stuck).
2. **그 클러스터에 쓰는 모든 쓰기 주체를 먼저 멈춘다.** API 서버, 배치, 스트림 컨슈머, CDC 커넥터를 모두 포함한다. 쓰기가 남은 채 primary를 내리면 같은 요청과 재시도(retryWrites, 애플리케이션 재시도)가 새 primary로 몰린다. 새 primary도 같은 부하를 받아 같은 방식으로 멈출 수 있다. 재시도가 부하를 키우는 경로는 [애플리케이션 재시도 × retryWrites](/ko/dev/MongoDB/retry-writes-and-app-retry)에서 다룬다.
3. **쓰기 주체가 멈춘 것을 확인한 뒤 멈춘 primary mongod에 `kill -9`를 보낸다.** 확인은 각 주체의 처리 지표가 0이 됐는지로 한다. 확신이 없으면 kill -9를 미루고 기다린다. kill -9 뒤에는 heartbeat가 끊기므로 secondary들이 선거를 시작한다(`electionTimeoutMillis` 기본 10초).
4. **새 primary가 정상인지 확인하고 쓰기를 단계적으로 재개한다.** `rs.status()`에서 다른 멤버가 `PRIMARY`인지 본다. 그 뒤 쓰기 주체를 하나씩 켠다. 하나를 켤 때마다 write ticket 여유와 처리량을 확인하고 그다음 주체로 넘어간다.

하지 말아야 할 일은 셋이다.

- killOp과 stepDown을 반복하며 시간을 쓰지 않는다. 엔진 안 스레드에는 닿지 않는다.
- mongos에서 쓰기 작업에 killOp을 보내지 않는다. shard로 전파되지 않는다.
- primary가 멈춘 shard에서 secondary를 재시작하지 않는다. 재시작한 secondary는 [샤드 메타데이터를 다시 받아야 한다](/ko/dev/MongoDB/secondary-read-staleconfig). 그 갱신이 멈춘 primary를 거친다.

> [!WARNING]
> **쓰기를 남긴 채 primary만 내리지 않는다.** 2단계를 건너뛰고 kill -9부터 하면 같은 정지가 새 primary로 옮겨 갈 수 있다.

## 평소에 준비할 것

"이 클러스터에 누가 쓰는가, 각각 어떻게 멈추는가"를 한 페이지 목록으로 미리 둔다. 아래는 형식 예시이며 값은 모두 가상이다.

| 쓰기 주체 | 종류 | 멈추는 방법 | 재개 순서 |
|---|---|---|---|
| `store-inventory-writer` | Kafka 컨슈머 | 컨슈머 레플리카 수를 0으로 줄임 | 2 |
| 변경 이벤트 CDC 커넥터 | CDC | 커넥터 일시 정지 | 1 |

목록에는 멈춘 것을 확인하는 지표도 함께 적는다. 목록에서 빠진 쓰기 주체는 대응 중에도 새 primary에 계속 쓴다.

## 직접 재현해 보기

> [!WARNING]
> 실행으로 검증하지 않은 절차다. 아래 결과는 문서와 소스로 예상한 것이다.

엔진 안 spin 재현은 3/6편 [WiredTiger 스냅샷 pause 루프 livelock](/ko/dev/MongoDB/wiredtiger-snapshot-spin-livelock)에서 다룬다. 여기서는 interrupt point를 지나는 긴 쓰기에 각 수단이 어떻게 반응하는지 테스트용 3멤버 레플리카셋에서 본다.

1. 컬렉션에 문서 100만 건(예시값)을 넣는다.

   ```javascript
   use test
   for (let b = 0; b < 100; b++)
     db.store_inventory.insertMany(Array.from({ length: 10000 },
       (_, j) => ({ _id: { productId: j % 1000, storeId: b * 10000 + j }, qty: 0 })))
   ```

2. 셸 A에서 오래 걸리는 쓰기를 실행한다.

   ```javascript
   db.store_inventory.updateMany({}, { $inc: { qty: 1 } })
   ```

3. 셸 B에서 opid를 찾아 killOp을 보낸다.

   ```javascript
   db.currentOp({ op: "update", ns: "test.store_inventory" }).inprog.map(o => o.opid)
   db.killOp(<opid>)
   ```

   예상 결과: killOp은 `ok: 1`을 돌려준다. 셸 A의 `updateMany`는 다음 interrupt point에서 중단 오류로 끝난다.

4. 2단계를 다시 실행하고 셸 B에서 stepDown을 보낸다.

   ```javascript
   db.adminCommand({ replSetStepDown: 60, secondaryCatchUpPeriodSecs: 10 })
   ```

   예상 결과: 로그에 `Starting to kill user operations`가 남는다. `updateMany`는 종료 표시를 받고 끝난다. primary는 secondary로 내려간다.

5. 2단계를 다시 실행하고 그 mongod에 SIGTERM(`kill -15`)을 보낸다.

   예상 결과: 종료 경로의 네 줄이 로그에 차례로 남고 프로세스가 끝난다.

샤드 클러스터라면 2·3단계를 mongos에서 해 본다. 예상 결과는 shard primary에 작업이 남는 것이다.

## 확인하지 못한 것

> [!WARNING]
> - `kill -9` 뒤 mongod가 journal과 마지막 체크포인트로 어디까지 복구하는지 확인하지 않았다.
> - SIGTERM 종료가 끝나지 않는다는 결론은 `db.cpp`를 읽고 내린 추론이다. 실제 로그는 보지 않았다.
> - 4.2 이후 버전의 stepDown·종료 경로는 확인하지 않았다.

## 참고 자료

- [killOp (4.2)](https://github.com/mongodb/docs/blob/v4.2/source/reference/command/killOp.txt): github.com
- [Glossary: interrupt point (4.2)](https://github.com/mongodb/docs/blob/v4.2/source/reference/glossary.txt): github.com
- [Terminate Running Operations (4.2)](https://github.com/mongodb/docs/blob/v4.2/source/tutorial/terminate-running-operations.txt): github.com
- [replSetStepDown 공통 설명 (4.2)](https://github.com/mongodb/docs/blob/v4.2/source/includes/extracts-rs-stepdown.yaml): github.com
- [Manage mongod Processes (4.2)](https://github.com/mongodb/docs/blob/v4.2/source/tutorial/manage-mongodb-processes.txt): github.com
- [src/mongo/db/operation_context.h (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/operation_context.h): github.com
- [src/mongo/db/concurrency/lock_state.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/concurrency/lock_state.cpp): github.com
- [src/mongo/db/repl/replication_coordinator_impl.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/repl/replication_coordinator_impl.cpp): github.com
- [src/mongo/db/db.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/db.cpp): github.com
- [src/third_party/wiredtiger/src/txn/txn.c (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/txn/txn.c): github.com
- [SERVER-38994 Step down on SIGTERM](https://jira.mongodb.org/browse/SERVER-38994): jira.mongodb.org

## 관련 문서

- [ORDERED bulk + hashed 샤드키 = 왕복 약 n(1−1/S)번](/ko/dev/MongoDB/ordered-bulk-hashed-shard-round-trips): dev/MongoDB/ordered-bulk-hashed-shard-round-trips
- [애플리케이션 재시도 × retryWrites, socketTimeout vs maxTimeMS](/ko/dev/MongoDB/retry-writes-and-app-retry): dev/MongoDB/retry-writes-and-app-retry
- [WiredTiger 스냅샷 pause 루프 livelock](/ko/dev/MongoDB/wiredtiger-snapshot-spin-livelock): dev/MongoDB/wiredtiger-snapshot-spin-livelock
- [heartbeat는 살아 있는데 일 못 하는 primary](/ko/dev/MongoDB/primary-alive-but-stuck): dev/MongoDB/primary-alive-but-stuck
- [secondaryPreferred 읽기도 primary가 멈춘 shard에서는 StaleConfig로 막힌다](/ko/dev/MongoDB/secondary-read-staleconfig): dev/MongoDB/secondary-read-staleconfig
