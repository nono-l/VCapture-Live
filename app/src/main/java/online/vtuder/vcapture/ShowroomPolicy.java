package online.vtuder.vcapture;

import java.net.URI;

/** Restrict top-level navigation and the session used by the read-only room client. */
final class ShowroomPolicy {
    static final String HOME="https://www.showroom-live.com/";
    static final String SOCKET="https://online.showroom-live.com/";
    interface Session {String forUrl(String url);}
    static boolean page(String url){
        if(url==null || url.indexOf('\\')>=0)return false;
        try{
            URI u=URI.create(url);
            return "https".equalsIgnoreCase(u.getScheme()) && u.getRawUserInfo()==null &&
                (u.getPort()==-1 || u.getPort()==443) &&
                ("www.showroom-live.com".equalsIgnoreCase(u.getHost()) || "showroom-live.com".equalsIgnoreCase(u.getHost()));
        }catch(IllegalArgumentException e){return false;}
    }
    static String roomCandidate(String result){
        if(result==null || !result.matches("(mine|view):(/r/[a-zA-Z0-9_.~-]{1,128}|[1-9][0-9]{0,11})"))return "";
        String value=result.substring(5);
        if(!value.startsWith("/"))return value;
        if(value.equals("/r/.") || value.equals("/r/.."))return "";
        return HOME+value.substring(1);
    }
    static boolean readOnly(String url){
        if(SOCKET.equals(url))return true;
        if(url==null || !url.startsWith(HOME))return false;
        String path=url.substring(HOME.length());
        return path.matches("api/live/(live_info|gift_list)[?]room_id=[1-9][0-9]{0,11}") ||
            path.matches("api/room/status[?]room_url_key=[a-zA-Z0-9_.~-]{1,128}");
    }
    static String forRequest(Session session,String url){
        if(session==null || !readOnly(url))return "";
        String raw;
        try{raw=session.forUrl(url);}catch(RuntimeException e){return "";}
        if(raw==null || raw.length()>16384)return "";
        for(int i=0;i<raw.length();i++)if(raw.charAt(i)<32 || raw.charAt(i)>126)return "";
        return raw;
    }
    static boolean linked(boolean obs,boolean enabled,boolean rehearsal){
        return obs && enabled && !rehearsal;
    }
}
