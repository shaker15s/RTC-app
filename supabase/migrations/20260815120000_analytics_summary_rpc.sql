-- ═══════════════════════════════════════════════════════════════════
--  Masar RTC v100 — Server-Side Analytics Summary RPC
--  Replaces six unbounded client table queries in fetchAnalyticsBundle
--  with one constant-size SECURITY DEFINER RPC enforcing role checks,
--  volunteer batch-ownership scoping, and email privacy.
-- ═══════════════════════════════════════════════════════════════════

DROP FUNCTION IF EXISTS public.get_analytics_summary();
CREATE OR REPLACE FUNCTION public.get_analytics_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN;
  v_students_count INT := 0;
  v_volunteers_count INT := 0;
  v_courses_count INT := 0;
  v_batches_count INT := 0;
  v_enrollments_count INT := 0;
  v_certs_count INT := 0;
  v_attendance_total INT := 0;
  v_attendance_present INT := 0;
  v_recent_profiles JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_staff() THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  v_is_admin := public.is_admin();

  -- Active courses count (visible to both admins and volunteers)
  SELECT COUNT(*)::INT
    INTO v_courses_count
    FROM public.courses
   WHERE is_active = true;

  IF v_is_admin THEN
    SELECT
      COUNT(*) FILTER (WHERE role = 'student')::INT,
      COUNT(*) FILTER (WHERE role = 'volunteer')::INT
      INTO v_students_count, v_volunteers_count
      FROM public.profiles;

    SELECT COUNT(*)::INT
      INTO v_batches_count
      FROM public.batches
     WHERE is_active = true;

    SELECT COUNT(*)::INT
      INTO v_enrollments_count
      FROM public.enrollments;

    SELECT COUNT(*)::INT
      INTO v_certs_count
      FROM public.certs;

    SELECT
      COUNT(*)::INT,
      COUNT(*) FILTER (WHERE status = 'present')::INT
      INTO v_attendance_total, v_attendance_present
      FROM public.attendance;

    SELECT COALESCE(jsonb_agg(row_data ORDER BY created_at DESC), '[]'::jsonb)
      INTO v_recent_profiles
      FROM (
        SELECT
          p.created_at,
          jsonb_build_object(
            'id', p.id,
            'full_name', p.full_name,
            'role', p.role,
            'status', p.status,
            'email', p.email,
            'points', COALESCE(p.points, 0),
            'branch_id', p.branch_id,
            'avatar_url', p.avatar_url,
            'created_at', p.created_at
          ) AS row_data
          FROM public.profiles p
         ORDER BY p.created_at DESC
         LIMIT 12
      ) recent;
  ELSE
    -- Volunteer scope mirrors RLS policies on profiles, batches, enrollments, certs, and attendance
    SELECT
      COUNT(*) FILTER (WHERE p.role = 'student')::INT,
      COUNT(*) FILTER (WHERE p.role = 'volunteer')::INT
      INTO v_students_count, v_volunteers_count
      FROM public.profiles p
     WHERE p.id = v_uid
        OR EXISTS (
          SELECT 1
            FROM public.enrollments e
            JOIN public.batches b ON b.id = e.batch_id
           WHERE e.student_id = p.id
             AND b.instructor_id = v_uid
        );

    SELECT COUNT(*)::INT
      INTO v_batches_count
      FROM public.batches b
     WHERE b.is_active = true
       AND b.instructor_id = v_uid;

    SELECT COUNT(*)::INT
      INTO v_enrollments_count
      FROM public.enrollments e
     WHERE e.student_id = v_uid
        OR EXISTS (
          SELECT 1
            FROM public.batches b
           WHERE b.id = e.batch_id
             AND b.instructor_id = v_uid
        );

    SELECT COUNT(*)::INT
      INTO v_certs_count
      FROM public.certs c
     WHERE c.student_id = v_uid
        OR (
          c.batch_id IS NOT NULL
          AND EXISTS (
            SELECT 1
              FROM public.batches b
             WHERE b.id = c.batch_id
               AND b.instructor_id = v_uid
          )
        );

    SELECT
      COUNT(*)::INT,
      COUNT(*) FILTER (WHERE a.status = 'present')::INT
      INTO v_attendance_total, v_attendance_present
      FROM public.attendance a
     WHERE a.student_id = v_uid
        OR EXISTS (
          SELECT 1
            FROM public.sessions s
            JOIN public.batches b ON b.id = s.batch_id
           WHERE s.id = a.session_id
             AND b.instructor_id = v_uid
        );

    SELECT COALESCE(jsonb_agg(row_data ORDER BY created_at DESC), '[]'::jsonb)
      INTO v_recent_profiles
      FROM (
        SELECT
          p.created_at,
          jsonb_build_object(
            'id', p.id,
            'full_name', p.full_name,
            'role', p.role,
            'status', p.status,
            'points', COALESCE(p.points, 0),
            'branch_id', p.branch_id,
            'avatar_url', p.avatar_url,
            'created_at', p.created_at
          ) AS row_data
          FROM public.profiles p
         WHERE p.id = v_uid
            OR EXISTS (
              SELECT 1
                FROM public.enrollments e
                JOIN public.batches b ON b.id = e.batch_id
               WHERE e.student_id = p.id
                 AND b.instructor_id = v_uid
            )
         ORDER BY p.created_at DESC
         LIMIT 12
      ) recent;
  END IF;

  RETURN jsonb_build_object(
    'students_count', COALESCE(v_students_count, 0),
    'volunteers_count', COALESCE(v_volunteers_count, 0),
    'courses_count', COALESCE(v_courses_count, 0),
    'batches_count', COALESCE(v_batches_count, 0),
    'enrollments_count', COALESCE(v_enrollments_count, 0),
    'certs_count', COALESCE(v_certs_count, 0),
    'attendance_total', COALESCE(v_attendance_total, 0),
    'attendance_present', COALESCE(v_attendance_present, 0),
    'recent_profiles', COALESCE(v_recent_profiles, '[]'::jsonb)
  );
END $$;

REVOKE ALL ON FUNCTION public.get_analytics_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_analytics_summary() TO authenticated;

NOTIFY pgrst, 'reload schema';
