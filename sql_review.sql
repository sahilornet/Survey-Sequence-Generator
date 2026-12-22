USE [panvel_survey_2026];
GO
-- Read-only diagnostics. Confirm key/type/constraint assumptions before writes.
SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA='dbo' AND TABLE_NAME='society_master'
AND COLUMN_NAME IN ('society_id','ward_id','pocket_id','sequence_no','longitude','latitude','is_active');

SELECT ward_id, society_id, COUNT(*) AS duplicate_count
FROM dbo.society_master GROUP BY ward_id,society_id HAVING COUNT(*)>1;

SELECT ward_id, sequence_no, COUNT(*) AS duplicate_count
FROM dbo.society_master WHERE sequence_no>0
GROUP BY ward_id,sequence_no HAVING COUNT(*)>1;

SELECT ward_id,COUNT(*) AS active_societies,
SUM(CASE WHEN TRY_CONVERT(float,latitude) BETWEEN -90 AND 90
AND TRY_CONVERT(float,longitude) BETWEEN -180 AND 180
AND NOT (TRY_CONVERT(float,latitude)=0 AND TRY_CONVERT(float,longitude)=0)
THEN 1 ELSE 0 END) AS mapped_societies
FROM dbo.society_master WHERE is_active=1 GROUP BY ward_id;

-- Review existing indexes before considering this nonunique index:
-- CREATE INDEX IX_society_master_ward_society ON dbo.society_master(ward_id,society_id);
