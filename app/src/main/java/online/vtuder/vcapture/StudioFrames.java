package online.vtuder.vcapture;

import java.util.ArrayDeque;

/**
 * Pictures from the editor, held back by the same delay as its sound so both
 * reach the encoder together. A taken picture is never followed by an older one.
 */
final class StudioFrames<T> {
    private static final class Entry<T>{final T value;final long at;Entry(T v,long t){value=v;at=t;}}
    static final int MAX_DELAY_MS=600;
    private final ArrayDeque<Entry<T>> queue=new ArrayDeque<>();
    private final int limit;
    StudioFrames(int limit){this.limit=Math.max(2,limit);}
    synchronized void add(T value,long nowMs){
        queue.addLast(new Entry<>(value,nowMs));
        while(queue.size()>limit)queue.removeFirst();
        while(queue.size()>1 && nowMs-queue.peekFirst().at>MAX_DELAY_MS*2)queue.removeFirst();
    }
    /** The newest picture that has waited at least delayMs, or null to repeat the last one. */
    synchronized T take(long nowMs,int delayMs){
        int delay=Math.max(0,Math.min(MAX_DELAY_MS,delayMs));
        T chosen=null;
        while(!queue.isEmpty() && nowMs-queue.peekFirst().at>=delay)chosen=queue.removeFirst().value;
        return chosen;
    }
    synchronized void clear(){queue.clear();}
    synchronized int size(){return queue.size();}
}
