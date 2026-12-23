/** 正式環境 2026-12-24 查到的形狀。reads、hour 是整期與最近一小時讀的列數；own 是其中繁星捕手的。 */
export const answer = ({reads = 9.88e9, hour = 1e6, own = hour, memory = 205125629086007, disk = 764152516000000, r2 = 883, neurons = 80} = {}) => ({
  d1: [{sum: {rowsRead: reads, rowsWritten: 205790}, dimensions: {databaseId: 'a'}}], d1Hour: [{sum: {rowsRead: hour, rowsWritten: 100}, dimensions: {databaseId: 'a'}}],
  d1Size: [{max: {databaseSizeBytes: 7e7}, dimensions: {databaseId: 'a'}}, {max: {databaseSizeBytes: 6e7}, dimensions: {databaseId: 'a'}}, {max: {databaseSizeBytes: 5e6}, dimensions: {databaseId: 'b'}}],
  queries: [{sum: {rowsRead: own}, dimensions: {query: 'SELECT 1 FROM downloadstarry_sync_videos v'}}, {sum: {rowsRead: hour - own}, dimensions: {query: 'SELECT * FROM echoes'}}],
  worker: [{sum: {requests: 196600, cpuTimeUs: 1343305650}}], workerHour: [{sum: {requests: 2268, cpuTimeUs: 18657726}}],
  object: [{sum: {requests: 29118}}], objectHour: [{sum: {requests: 542}}],
  objectTime: [{sum: {duration: 24418, rowsRead: 4992, rowsWritten: 1221, inboundWebsocketMsgCount: 0}}], objectTimeHour: [], objectSize: [{max: {storedBytes: 53248}, dimensions: {namespaceId: 'n'}}],
  box: [{sum: {allocatedMemory: memory, allocatedDisk: disk, cpuTimeSec: 5448, txBytes: 34587335712}, dimensions: {applicationId: 'x'}}],
  boxHour: [{sum: {allocatedMemory: 3600 * 2 ** 30, allocatedDisk: 3600 * 4e9, cpuTimeSec: 67, txBytes: 8e8}, dimensions: {applicationId: 'a0396e0a-0dac-4976-a7ff-07f1c02abc26'}}],
  kv: [{sum: {requests: 4420}, dimensions: {actionType: 'read'}}, {sum: {requests: 1740}, dimensions: {actionType: 'write'}}], kvHour: [], kvSize: [{max: {byteCount: 192758}, dimensions: {namespaceId: 'k'}}],
  r2: [{sum: {requests: r2}, dimensions: {actionType: 'PutObject'}}, {sum: {requests: 15390}, dimensions: {actionType: 'GetObject'}}, {sum: {requests: 11}, dimensions: {actionType: 'ReportUsageSummary'}}, {sum: {requests: 5e7}, dimensions: {actionType: 'DeleteObject'}}],
  r2Hour: [], r2Size: [{max: {payloadSize: 3.1e9, metadataSize: 39137}, dimensions: {bucketName: 'b', storageClass: 'Standard'}}],
  ai: [{sum: {totalNeurons: neurons}, dimensions: {date: '2026-12-11'}}, {sum: {totalNeurons: 30}, dimensions: {date: '2026-12-23'}}], aiHour: [],
  queue: [], queueHour: [], build: [{sum: {buildMinutes: 126.7}}],
});
