-- Storage buckets. Files of a mother live under "<mother_id>/..." in voice and papers.
--   voice       private  her recordings (landmark, chat, visit notes); deleted after transcription
--   papers      private  MCP card, reports, insurance photos
--   tts         private  /tts cache by text hash; the API hands out signed URLs
--   call-audio  public   pre-made ElevenLabs clips that Twilio <Play>s (no personal data)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('voice',      'voice',      false,  5242880, array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/wav']),
  ('papers',     'papers',     false, 10485760, array['image/jpeg', 'image/png', 'image/heic', 'image/webp', 'application/pdf']),
  ('tts',        'tts',        false,  2097152, array['audio/mpeg', 'audio/wav', 'audio/mp4']),
  ('call-audio', 'call-audio', true,   2097152, array['audio/mpeg', 'audio/wav'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- voice + papers: the mother and her ASHA, by the first folder of the path.
create policy janani_read on storage.objects for select to authenticated
  using (bucket_id in ('voice', 'papers')
         and (storage.foldername(name))[1] in (select m::text from private.accessible_mother_ids() as m));

create policy janani_upload on storage.objects for insert to authenticated
  with check (bucket_id in ('voice', 'papers')
              and (storage.foldername(name))[1] in (select m::text from private.accessible_mother_ids() as m));

create policy janani_replace on storage.objects for update to authenticated
  using (bucket_id in ('voice', 'papers')
         and (storage.foldername(name))[1] in (select m::text from private.accessible_mother_ids() as m))
  with check (bucket_id in ('voice', 'papers')
              and (storage.foldername(name))[1] in (select m::text from private.accessible_mother_ids() as m));

create policy janani_delete on storage.objects for delete to authenticated
  using (bucket_id in ('voice', 'papers')
         and (storage.foldername(name))[1] in (select m::text from private.accessible_mother_ids() as m));

-- tts and call-audio: written by the API (service role) only; call-audio is read by public URL.
