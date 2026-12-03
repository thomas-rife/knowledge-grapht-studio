import { supabase } from '@/lib/supabase';
export async function courseRequest(path: string, body?: object) {
  const { data, error } = await supabase!.auth.getSession();
  if (error || !data.session) throw new Error('Sign in to access courses.');
  const response = await fetch(path,{method:body?'POST':'GET',cache:'no-store',headers:{Authorization:`Bearer ${data.session.access_token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Course request failed.');
  return result;
}
